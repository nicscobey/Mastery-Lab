"use client";

import { useEffect, useRef, useState } from "react";
import type { PictureActions, PictureState } from "@/app/ui/picture-text-field";
import { pictureFileProblem, PictureError, shrinkPicture, type ShrunkPicture } from "@/lib/picture-shrink";
import type { EditorPicture } from "@/lib/question-pictures";
import { createClient } from "@/lib/supabase/client";

export const LIMIT_PROBLEM =
  "Your pictures have reached STEMwise's 1 GB limit. Remove pictures from questions you no longer use, then add this one again.";

const BUCKET = "question-pictures";

/**
 * The question editor's pictures: those it opened with, and those added
 * since. A new picture is shrunk and uploaded at once into the teacher's own
 * folder; the question only points at it when it's saved. A picture added and
 * then removed before saving is deleted again (nothing else uses it).
 */
export function usePictureUploads(initial: EditorPicture[], teacherId: string): PictureActions & {
  /** A picture in use is still uploading: the question isn't saved yet. */
  busy: (ids: string[]) => boolean;
  failed: (ids: string[]) => boolean;
  /** For the form: the pictures in use, as set_question_pictures takes them. */
  saved: (ids: string[]) => { id: string; path: string; width: number; height: number; alt: string }[];
} {
  const [pictures, setPictures] = useState<Record<string, PictureState>>(() =>
    Object.fromEntries(initial.map((p) => [p.id, { ...p, status: "ready" as const }])),
  );
  const shrunk = useRef(new Map<string, ShrunkPicture>());
  const fresh = useRef(new Set<string>());
  const urls = useRef<string[]>([]);

  useEffect(() => {
    const made = urls.current;
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const update = (id: string, change: Partial<PictureState>) =>
    setPictures((all) => (all[id] ? { ...all, [id]: { ...all[id], ...change } } : all));

  async function upload(id: string) {
    const s = shrunk.current.get(id);
    const path = `${teacherId}/${id}.${s?.ext ?? "webp"}`;
    if (!s) return;
    update(id, { status: "uploading" });
    const { error } = await createClient().storage.from(BUCKET).upload(path, s.blob, { contentType: s.type, upsert: false });
    // Already there (a retry after the answer was lost): that's fine.
    const ok = !error || /exists|duplicate/i.test(error.message);
    // The teacher's own folder is always allowed, so a refusal by the
    // bucket's rules means the 1 GB limit is reached.
    const full = !ok && /row-level security|unauthorized|policy/i.test(error.message);
    update(id, ok ? { status: "ready" } : full ? { status: "failed", problem: LIMIT_PROBLEM } : { status: "failed" });
  }

  function add(file: File): string | null {
    if (pictureFileProblem(file)) return null;
    const id = crypto.randomUUID();
    const preview = URL.createObjectURL(file);
    urls.current.push(preview);
    fresh.current.add(id);
    setPictures((all) => ({ ...all, [id]: { id, path: "", width: 4, height: 3, alt: "", url: preview, status: "uploading" } }));
    void shrinkPicture(file)
      .then((s) => {
        shrunk.current.set(id, s);
        update(id, { path: `${teacherId}/${id}.${s.ext}`, width: s.width, height: s.height });
        return upload(id);
      })
      .catch((e: unknown) => {
        // It couldn't be read: the card says why, and Retry can't help.
        update(id, { status: "failed", problem: e instanceof PictureError ? e.message : "That picture couldn't be opened. Try another file." });
      });
    return id;
  }

  function forget(id: string) {
    const p = pictures[id];
    if (p && fresh.current.has(id) && p.path && p.status === "ready") {
      // Best effort: the bucket only lets the teacher remove a file nothing uses.
      void createClient().storage.from(BUCKET).remove([p.path]);
    }
    shrunk.current.delete(id);
    if (fresh.current.has(id)) {
      setPictures((all) => {
        const rest = { ...all };
        delete rest[id];
        return rest;
      });
    }
  }

  return {
    pictures,
    add,
    retry: (id) => void upload(id),
    setAlt: (id, alt) => update(id, { alt }),
    forget,
    busy: (ids) => ids.some((id) => pictures[id]?.status === "uploading"),
    failed: (ids) => ids.some((id) => pictures[id]?.status === "failed"),
    saved: (ids) =>
      ids.flatMap((id) => {
        const p = pictures[id];
        return p && p.status === "ready" && p.path ? [{ id, path: p.path, width: p.width, height: p.height, alt: p.alt.trim() }] : [];
      }),
  };
}
