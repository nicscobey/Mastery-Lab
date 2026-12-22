"use client";

import { useRef, useState } from "react";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { pictureMarker, textParts, type EditorPicture } from "@/lib/question-pictures";

// A text box that can hold pictures (docs/number-and-picture-questions-design.md,
// "Teacher"): text and pictures as blocks, one after another. "Add picture"
// (or pasting or dropping a picture into the text) puts the picture after
// the line the cursor is on. Each picture has its tools: Describe it, Replace,
// Remove, Move up and down. The saved text holds a [[picture:<id>]] line per
// picture; it's never shown as text here.

type Block = { key: number; kind: "text"; text: string } | { key: number; kind: "picture"; id: string };

/** A picture being added: what the editor shows until it's uploaded. */
export type PictureState = EditorPicture & {
  status: "ready" | "uploading" | "failed";
  /** Why it couldn't be used (the file couldn't be read): Retry can't help. */
  problem?: string;
};

export type PictureActions = {
  pictures: Record<string, PictureState>;
  /** Uploads a file; the new picture's id at once (it shows "Uploading…"), or null if the file was refused. */
  add: (file: File) => string | null;
  retry: (id: string) => void;
  setAlt: (id: string, alt: string) => void;
  forget: (id: string) => void;
};

// Keys for the blocks: React's only, never shown or saved.
let lastKey = 0;
const nextKey = () => (lastKey += 1);

const serialize = (blocks: Block[]) =>
  blocks
    .map((b) => (b.kind === "picture" ? pictureMarker(b.id) : b.text.replace(/^\n+|\n+$/g, "")))
    .filter((t) => t.trim() !== "")
    .join("\n");

function blocksOf(text: string): Block[] {
  const blocks: Block[] = textParts(text).map((p) =>
    p.kind === "text" ? { key: nextKey(), kind: "text", text: p.text } : { key: nextKey(), kind: "picture", id: p.id },
  );
  return withTextAround(blocks);
}

/** A text box before the first picture, after the last, and between two pictures, so there's always somewhere to type. */
function withTextAround(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    if (b.kind === "picture" && (out.length === 0 || out[out.length - 1].kind === "picture")) out.push({ key: nextKey(), kind: "text", text: "" });
    if (b.kind === "text" && out.length > 0 && out[out.length - 1].kind === "text") {
      const last = out[out.length - 1] as Block & { kind: "text" };
      out[out.length - 1] = { ...last, text: [last.text, b.text].filter((t) => t).join("\n") };
      continue;
    }
    out.push(b);
  }
  if (out.length === 0 || out[out.length - 1].kind === "picture") out.push({ key: nextKey(), kind: "text", text: "" });
  return out;
}

export function PictureTextField({
  id,
  name,
  label,
  initial,
  rows = 3,
  maxLength,
  required = false,
  onChange,
  pictures,
  pictureLabel,
}: {
  /** The first box's id: the field's label points at it. */
  id: string;
  /** The form field the whole text is posted as. */
  name: string;
  /** Read out for the boxes after the first ("Question, continued"). */
  label: string;
  initial: string;
  rows?: number;
  maxLength: number;
  required?: boolean;
  onChange?: (text: string) => void;
  pictures: PictureActions;
  /** "question" or "explanation": in the tools' names ("Picture 1 in the question"). */
  pictureLabel: string;
}) {
  const [blocks, setBlocksState] = useState<Block[]>(() => blocksOf(initial));
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const boxes = useRef(new Map<number, HTMLTextAreaElement>());
  // Where "Add picture" puts the picture: the box and the cursor last used.
  const caret = useRef<{ key: number; at: number } | null>(null);
  const replacing = useRef<string | null>(null);

  function setBlocks(next: Block[]) {
    const tidy = withTextAround(next);
    setBlocksState(tidy);
    onChange?.(serialize(tidy));
  }

  /** Puts a new picture after the line the cursor is on (or at the end). */
  function place(file: File, at = caret.current) {
    const pictureId = pictures.add(file);
    if (!pictureId) {
      setProblem(pictureProblem(file));
      return;
    }
    setProblem(null);
    const picture: Block = { key: nextKey(), kind: "picture", id: pictureId };
    const index = at ? blocks.findIndex((b) => b.key === at.key) : -1;
    if (index < 0) {
      setBlocks([...blocks, picture]);
      return;
    }
    const box = blocks[index] as Block & { kind: "text" };
    const lineEnd = box.text.indexOf("\n", at!.at);
    const cut = lineEnd < 0 ? box.text.length : lineEnd;
    const before = { ...box, text: box.text.slice(0, cut) };
    const after: Block = { key: nextKey(), kind: "text", text: box.text.slice(cut).replace(/^\n/, "") };
    setBlocks([...blocks.slice(0, index), before, picture, after, ...blocks.slice(index + 1)]);
  }

  function replace(oldId: string, file: File) {
    const newId = pictures.add(file);
    if (!newId) {
      setProblem(pictureProblem(file));
      return;
    }
    setProblem(null);
    const alt = pictures.pictures[oldId]?.alt ?? "";
    if (alt) pictures.setAlt(newId, alt);
    pictures.forget(oldId);
    setBlocks(blocks.map((b) => (b.kind === "picture" && b.id === oldId ? { ...b, id: newId } : b)));
  }

  function remove(pictureId: string) {
    pictures.forget(pictureId);
    setBlocks(blocks.filter((b) => !(b.kind === "picture" && b.id === pictureId)));
  }

  /** Moves a picture past the block before it (up) or after it (down). */
  function move(pictureId: string, step: -1 | 1) {
    const i = blocks.findIndex((b) => b.kind === "picture" && b.id === pictureId);
    // Skip an empty text box: moving past nothing isn't a move.
    let j = i + step;
    while (j >= 0 && j < blocks.length && blocks[j].kind === "text" && !(blocks[j] as { text: string }).text.trim()) j += step;
    if (i < 0 || j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    setBlocks(next);
  }

  const pictureBlocks = blocks.filter((b): b is Block & { kind: "picture" } => b.kind === "picture");
  const firstText = blocks.findIndex((b) => b.kind === "text");

  return (
    <div
      className={`mt-1 space-y-2 rounded-lg ${dragging ? "outline-2 outline-offset-4 outline-brand-500 outline-dashed" : ""}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        const file = e.dataTransfer.files?.[0];
        setDragging(false);
        if (!file) return;
        e.preventDefault();
        place(file);
      }}
    >
      <input type="hidden" name={name} value={serialize(blocks)} />
      {blocks.map((b, i) =>
        b.kind === "text" ? (
          <textarea
            key={b.key}
            id={i === firstText ? id : undefined}
            aria-label={i === firstText ? undefined : `${label}, continued`}
            ref={(el) => {
              if (el) boxes.current.set(b.key, el);
              else boxes.current.delete(b.key);
            }}
            rows={i === firstText && pictureBlocks.length === 0 ? rows : 2}
            required={required && i === firstText && pictureBlocks.length === 0}
            maxLength={maxLength}
            value={b.text}
            onChange={(e) => setBlocks(blocks.map((x) => (x.key === b.key ? { ...b, text: e.target.value } : x)))}
            onSelect={(e) => (caret.current = { key: b.key, at: e.currentTarget.selectionEnd })}
            onFocus={(e) => (caret.current = { key: b.key, at: e.currentTarget.selectionEnd })}
            onPaste={(e) => {
              const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
              if (!file) return;
              e.preventDefault();
              place(file, { key: b.key, at: e.currentTarget.selectionEnd });
            }}
            className={`${inputClass} mt-0`}
          />
        ) : (
          <PictureCard
            key={b.key}
            n={pictureBlocks.findIndex((p) => p.id === b.id) + 1}
            where={pictureLabel}
            picture={pictures.pictures[b.id]}
            first={!blocks.slice(0, i).some(hasContent)}
            last={!blocks.slice(i + 1).some(hasContent)}
            onAlt={(alt) => pictures.setAlt(b.id, alt)}
            onRetry={() => pictures.retry(b.id)}
            onReplace={() => {
              replacing.current = b.id;
              fileInput.current?.click();
            }}
            onRemove={() => remove(b.id)}
            onMove={(step) => move(b.id, step)}
          />
        ),
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={`${secondaryButtonClass} mt-0`}
          onClick={() => {
            replacing.current = null;
            fileInput.current?.click();
          }}
          data-testid={`add-picture-${name}`}
        >
          Add picture
        </button>
        <span className="text-xs text-slate-500">Or paste or drag a picture into the text.</span>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="sr-only"
          tabIndex={-1}
          // Opened by "Add picture"; no name of its own, so it isn't another "Question" field.
          aria-hidden="true"
          data-testid={`picture-file-${name}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (replacing.current) replace(replacing.current, file);
            else place(file);
            replacing.current = null;
          }}
        />
      </div>
      {problem && (
        <p role="alert" className="text-sm text-red-700">
          {problem}
        </p>
      )}
    </div>
  );
}

const hasContent = (b: Block) => b.kind === "picture" || b.text.trim() !== "";

export function pictureProblem(file: File): string {
  if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) return "STEMwise can't use SVG pictures. Save it as PNG and try again.";
  if (file.size > 10 * 1024 * 1024) return "That picture is larger than 10 MB. Save a smaller copy and try again.";
  return "That isn't a picture STEMwise can use. Use a PNG, JPEG, GIF or WebP file.";
}

export function PictureCard({
  n,
  where,
  picture,
  first,
  last,
  onAlt,
  onRetry,
  onReplace,
  onRemove,
  onMove,
}: {
  n: number;
  where: string;
  picture: PictureState | undefined;
  first: boolean;
  last: boolean;
  onAlt: (alt: string) => void;
  onRetry: () => void;
  onReplace: () => void;
  onRemove: () => void;
  /** Absent where a picture has no order (a choice's). */
  onMove?: (step: -1 | 1) => void;
}) {
  const name = n > 0 ? `Picture ${n} in the ${where}` : `Picture in ${where}`;
  const box = picture ? { aspectRatio: `${picture.width} / ${picture.height}` } : { aspectRatio: "4 / 3" };
  return (
    <div role="group" aria-label={name} className="rounded-lg border border-slate-200 bg-slate-50 p-3" data-testid="editor-picture">
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative w-full shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100 sm:w-48" style={box}>
          {picture?.url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={picture.url} alt="" className={`h-full w-full object-contain ${picture.status === "uploading" ? "opacity-50" : ""}`} />
          )}
          {picture?.status === "uploading" && (
            <span className="absolute inset-0 flex items-center justify-center text-sm font-medium text-slate-700" data-testid="picture-uploading">
              Uploading…
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          {!picture && (
            <p role="alert" className="text-sm text-red-700" data-testid="picture-missing">
              This picture wasn&rsquo;t saved. Remove it, then add it again.
            </p>
          )}
          {picture?.status === "failed" &&
            (picture.problem ? (
              <p role="alert" className="text-sm text-red-700">
                {picture.problem}
              </p>
            ) : (
              <p role="alert" className="text-sm text-red-700">
                That picture didn&rsquo;t upload. Check your connection and try again.{" "}
                <button type="button" onClick={onRetry} className="font-medium underline">
                  Retry
                </button>
              </p>
            ))}
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Describe it</span>{" "}
            {!picture?.alt.trim() && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900" data-testid="no-description">
                No description yet
              </span>
            )}
            <span className="block text-xs text-slate-500">For students who can&rsquo;t see it.</span>
            <input
              type="text"
              maxLength={300}
              value={picture?.alt ?? ""}
              onChange={(e) => onAlt(e.target.value)}
              className={`${inputClass} mt-1`}
              aria-label={`Describe ${name.toLowerCase()}`}
            />
          </label>
          <div className="flex flex-wrap gap-2 text-sm">
            <button type="button" onClick={onReplace} className="rounded-md px-2 py-1 text-slate-700 hover:bg-slate-200" aria-label={`Replace ${name.toLowerCase()}`}>
              Replace
            </button>
            <button type="button" onClick={onRemove} className="rounded-md px-2 py-1 text-slate-700 hover:bg-slate-200" aria-label={`Remove ${name.toLowerCase()}`}>
              Remove
            </button>
            {onMove && (
              <>
                <button type="button" onClick={() => onMove(-1)} disabled={first} className="rounded-md px-2 py-1 text-slate-700 hover:bg-slate-200 disabled:cursor-not-allowed disabled:text-slate-500" aria-label={`Move ${name.toLowerCase()} up`}>
                  Move up
                </button>
                <button type="button" onClick={() => onMove(1)} disabled={last} className="rounded-md px-2 py-1 text-slate-700 hover:bg-slate-200 disabled:cursor-not-allowed disabled:text-slate-500" aria-label={`Move ${name.toLowerCase()} down`}>
                  Move down
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
