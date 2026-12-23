"use client";

import { useCallback, useState } from "react";
import { useOpenWork } from "@/app/ui/open-work";
import { Upload } from "tus-js-client";
import type { StoredFile } from "@/app/ui/editor/file-nodes";
import { prepareFileUpload, registerContentFile } from "@/lib/content-file-actions";
import { fileUploadProblem, isPictureType, sha256Hex, storedType } from "@/lib/content-files";
import { PictureError, shrinkPicture } from "@/lib/picture-shrink";
import type { FileMap } from "@/lib/rich-render";
import { createClient } from "@/lib/supabase/client";
import { getSupabaseEnv } from "@/lib/supabase/env";

// Uploading files and pictures into rich text (docs/resources-design.md §3,
// R2). Straight from the browser to the private bucket, into the teacher's
// own folder, named by the hash of the bytes, so the same file twice is
// stored once. Pictures are shrunk first (P1's shrinking). Files over 6 MB go
// up in resumable pieces, so a dropped connection picks up where it stopped.
// Then the database makes the file's row from what Storage recorded.

const BUCKET = "content-files";
const RESUMABLE_FROM = 6 * 1024 * 1024;

export type FileUploads = {
  /** Every file the text can show: the saved ones (with links) and new uploads. */
  files: Record<string, StoredFile>;
  /** Uploads; null with the problem said plainly. */
  upload: (file: File) => Promise<{ file: StoredFile; picture: boolean } | { problem: string }>;
  /** What's uploading now, for the line under the box. */
  uploading: { key: string; name: string; percent: number }[];
};

export const fromFileMap = (map: FileMap): Record<string, StoredFile> =>
  Object.fromEntries(Object.entries(map).map(([id, f]) => [id, { id, url: f.url, name: f.name, bytes: f.bytes, mime: f.mime }]));

const LIMIT_PROBLEM = "You've used all 10 GB of your storage. Remove files you don't use, or ask to have it raised.";

export function useFileUploads(initial: FileMap = {}): FileUploads {
  // On open work, also those in edits not saved yet, however many times the editor starts over.
  const work = useOpenWork();
  const remember = work?.remember;
  const [files, setFiles] = useState<Record<string, StoredFile>>(() => ({
    ...fromFileMap({ ...work?.files, ...initial }),
    ...(work?.remembered.uploads as Record<string, StoredFile> | undefined),
  }));
  const [uploading, setUploading] = useState<FileUploads["uploading"]>([]);

  const upload = useCallback<FileUploads["upload"]>(async (given) => {
    const problem = fileUploadProblem(given);
    if (problem) return { problem };
    const type = storedType(given)!;
    // Storage and the picture step read the type from the file itself, and a
    // file taken out of a zip (the Canvas import) has none: give it the one
    // worked out from its name.
    const file = given.type === type ? given : new File([given], given.name, { type });
    const picture = isPictureType(type);
    const key = `${Date.now()}-${Math.random()}`;
    setUploading((u) => [...u, { key, name: file.name, percent: 0 }]);
    const progress = (percent: number) => setUploading((u) => u.map((x) => (x.key === key ? { ...x, percent } : x)));
    try {
      let body: Blob = file;
      let contentType = type;
      let size: { width: number; height: number } | null = null;
      if (picture) {
        const s = await shrinkPicture(file);
        body = s.blob;
        contentType = s.type;
        size = { width: s.width, height: s.height };
      }
      const hash = await sha256Hex(await body.arrayBuffer());
      const supabase = createClient();
      // Who's adding it, and whether it's stored already, from the server (the session cookie).
      const ready = await prepareFileUpload(hash);
      if (!ready.ok) return { problem: ready.problem };
      const path = `${ready.teacherId}/${hash}`;
      // Stored before (by hash): no upload.
      if (!ready.known) {
        const sent = body.size > RESUMABLE_FROM ? await resumable(supabase, path, body, contentType, progress) : await whole(supabase, path, body, contentType);
        if (sent) return { problem: sent };
      }
      progress(100);
      const name = picture ? file.name.replace(/\.[a-z0-9]{1,5}$/i, contentType === "image/webp" ? ".webp" : ".jpg") : file.name;
      const recorded = await registerContentFile(hash, name, size?.width ?? null, size?.height ?? null);
      if (!recorded.ok) return { problem: recorded.problem };
      const stored: StoredFile = { id: recorded.id, url: recorded.url, name, bytes: body.size, mime: contentType, width: size?.width, height: size?.height };
      setFiles((all) => ({ ...all, [stored.id]: stored }));
      remember?.("uploads", (all) => ({ ...(all as Record<string, StoredFile> | undefined), [stored.id]: stored }));
      return { file: stored, picture };
    } catch (e) {
      if (e instanceof PictureError) return { problem: e.message };
      return { problem: "That file didn't upload. Check your connection and try again." };
    } finally {
      setUploading((u) => u.filter((x) => x.key !== key));
    }
  }, [remember]);

  return { files, upload, uploading };
}

type Supabase = ReturnType<typeof createClient>;

/** A small file in one go. Already there (an earlier try) counts as sent. */
async function whole(supabase: Supabase, path: string, body: Blob, contentType: string): Promise<string | null> {
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType, upsert: false });
  if (!error) return null;
  return problemOf(error.message, (error as { statusCode?: string }).statusCode);
}

function problemOf(message: string, status?: string | number): string | null {
  if (/exists|duplicate/i.test(message) || String(status) === "409") return null;
  if (/row-level security|policy|403|unauthorized/i.test(message) || String(status) === "403") return LIMIT_PROBLEM;
  if (/size|too large|413/i.test(message) || String(status) === "413") return "That file is larger than 100 MB. Make it smaller and try again.";
  if (/mime|type/i.test(message)) return "STEMwise can't store that kind of file.";
  return "That file didn't upload. Check your connection and try again.";
}

/** A large file in resumable pieces (Supabase Storage's TUS endpoint). */
async function resumable(supabase: Supabase, path: string, body: Blob, contentType: string, progress: (percent: number) => void): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return "You've been signed out. Sign in again, then add the file.";
  const { url, publishableKey } = getSupabaseEnv();
  return new Promise((resolve) => {
    const up = new Upload(body, {
      endpoint: `${url}/storage/v1/upload/resumable`,
      retryDelays: [0, 1000, 3000, 5000, 10000],
      headers: { authorization: `Bearer ${token}`, apikey: publishableKey, "x-upsert": "false" },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: RESUMABLE_FROM,
      metadata: { bucketName: BUCKET, objectName: path, contentType, cacheControl: "3600" },
      onProgress: (sent, total) => progress(Math.min(99, Math.round((sent / total) * 100))),
      onSuccess: () => resolve(null),
      onError: (e) => {
        const status = (e as { originalResponse?: { getStatus(): number } }).originalResponse?.getStatus();
        resolve(problemOf(String(e.message ?? e), status));
      },
    });
    void up.findPreviousUploads().then((previous) => {
      if (previous.length) up.resumeFromPreviousUpload(previous[0]);
      up.start();
    });
  });
}
