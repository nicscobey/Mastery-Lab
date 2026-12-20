"use client";

import { Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { createContext, useContext, useId } from "react";
import { fileKindText, fileSizeText } from "@/lib/rich-render";
import { FILE_PICTURE_SIZES } from "@/lib/rich-text-levels";

// Files stored in STEMwise, in the editor (docs/resources-design.md §3, R2).
// The text holds each file by its content_files id, never a link; the editor
// shows the picture or the file's card from the links it's given. A picture
// has its size, description (read aloud) and caption under it.

export type StoredFile = { id: string; url: string | null; name: string; bytes: number; mime: string; width?: number | null; height?: number | null };

export const FilesContext = createContext<Record<string, StoredFile>>({});

const SIZE_LABELS: Record<(typeof FILE_PICTURE_SIZES)[number], string> = { small: "Small", medium: "Medium", full: "Full width" };

function FilePictureView({ node, selected, updateAttributes, editor }: ReactNodeViewProps) {
  const files = useContext(FilesContext);
  const id = useId();
  const fileId = String(node.attrs.id ?? "");
  const f = files[fileId];
  const size = String(node.attrs.size ?? "full");
  const w = Number(node.attrs.width) || f?.width || 4;
  const h = Number(node.attrs.height) || f?.height || 3;
  const editable = editor.isEditable;
  return (
    <NodeViewWrapper className={`file-picture size-${size} my-2 ${selected ? "ring-2 ring-sky-500" : ""}`} data-testid="editor-file-picture" contentEditable={false}>
      {f?.url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={f.url} alt={String(node.attrs.alt || node.attrs.caption || "Picture")} style={{ aspectRatio: `${w} / ${h}` }} draggable={false} />
      ) : (
        <span className="flex items-center justify-center rounded bg-slate-100 p-4 text-center text-xs text-slate-600" style={{ aspectRatio: `${w} / ${h}` }}>
          Picture
        </span>
      )}
      {editable ? (
        <span className="mt-1 flex flex-wrap items-end gap-2 text-xs text-slate-700">
          <label className="flex flex-col">
            Size
            <select
              value={size}
              onChange={(e) => updateAttributes({ size: e.target.value })}
              className="mt-0.5 rounded border border-slate-300 px-1 py-0.5"
              data-testid="file-picture-size"
            >
              {FILE_PICTURE_SIZES.map((s) => (
                <option key={s} value={s}>
                  {SIZE_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-40 flex-1 flex-col" htmlFor={`${id}-alt`}>
            Description (read aloud)
            <input
              id={`${id}-alt`}
              value={String(node.attrs.alt ?? "")}
              maxLength={300}
              onChange={(e) => updateAttributes({ alt: e.target.value })}
              className="mt-0.5 rounded border border-slate-300 px-1.5 py-0.5"
              data-testid="file-picture-alt"
            />
          </label>
          <label className="flex min-w-40 flex-1 flex-col" htmlFor={`${id}-cap`}>
            Caption (optional)
            <input
              id={`${id}-cap`}
              value={String(node.attrs.caption ?? "")}
              maxLength={300}
              onChange={(e) => updateAttributes({ caption: e.target.value })}
              className="mt-0.5 rounded border border-slate-300 px-1.5 py-0.5"
              data-testid="file-picture-caption"
            />
          </label>
          {!node.attrs.alt ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">No description yet</span> : null}
        </span>
      ) : node.attrs.caption ? (
        <figcaption>{String(node.attrs.caption)}</figcaption>
      ) : null}
    </NodeViewWrapper>
  );
}

function FileCardView({ node, selected }: ReactNodeViewProps) {
  const files = useContext(FilesContext);
  const f = files[String(node.attrs.id ?? "")];
  const mime = String(node.attrs.mime ?? f?.mime ?? "");
  return (
    <NodeViewWrapper className={`file-card my-2 ${selected ? "ring-2 ring-sky-500" : ""}`} data-testid="editor-file-card" contentEditable={false}>
      <span className="file-kind">{fileKindText(mime)}</span>
      <span className="file-name">{String(node.attrs.name ?? f?.name ?? "File")}</span>
      <span className="file-size">{fileSizeText(Number(node.attrs.bytes) || f?.bytes || 1)}</span>
    </NodeViewWrapper>
  );
}

const attr = (name: string, fallback: string | null = null) => ({
  default: fallback,
  parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`) ?? fallback,
});

export const FilePictureNode = Node.create({
  name: "filePicture",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-file-picture") },
      alt: attr("alt", ""),
      caption: attr("caption", ""),
      size: attr("size", "full"),
      width: attr("width"),
      height: attr("height"),
    };
  },
  parseHTML() {
    return [{ tag: "div[data-file-picture]" }];
  },
  renderHTML({ node }) {
    const a = node.attrs;
    return [
      "div",
      {
        "data-file-picture": a.id,
        "data-alt": a.alt ?? "",
        "data-caption": a.caption ?? "",
        "data-size": a.size ?? "full",
        ...(a.width && a.height ? { "data-width": a.width, "data-height": a.height } : {}),
      },
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(FilePictureView);
  },
});

export const FileCardNode = Node.create({
  name: "fileCard",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-file") },
      name: attr("name", "File"),
      bytes: attr("bytes", "1"),
      mime: attr("mime", "application/octet-stream"),
    };
  },
  parseHTML() {
    return [{ tag: "div[data-file]" }];
  },
  renderHTML({ node }) {
    const a = node.attrs;
    return ["div", { "data-file": a.id, "data-name": a.name, "data-bytes": a.bytes, "data-mime": a.mime }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(FileCardView);
  },
});
