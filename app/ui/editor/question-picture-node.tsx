"use client";

import { Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { createContext, useContext } from "react";
import type { PictureState } from "@/app/ui/picture-text-field";

// A question picture in the editor (docs/resources-design.md §1a, "one
// format"): the node holds the question_pictures row's id, never a URL. The
// editor shows the picture (or "Uploading…") from the uploads it's given;
// describing, retrying and removing are on the picture's card under the box.

export const PicturesContext = createContext<Record<string, PictureState>>({});

function PictureView({ node, selected }: ReactNodeViewProps) {
  const pictures = useContext(PicturesContext);
  const id = String(node.attrs.id ?? "");
  const p = pictures[id];
  const box = p ? { aspectRatio: `${p.width} / ${p.height}`, maxWidth: `min(100%, ${p.width}px)` } : { aspectRatio: "4 / 3", maxWidth: "12rem" };
  return (
    <NodeViewWrapper
      className={`q-picture my-2 ${selected ? "ring-2 ring-sky-500" : ""}`}
      style={box}
      data-testid="editor-question-picture"
      contentEditable={false}
    >
      {p?.url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.url} alt={p.alt || "Picture"} className="h-full w-full object-contain" draggable={false} />
      ) : (
        <span className="flex h-full items-center justify-center p-2 text-center text-xs text-slate-600">
          {p?.status === "failed" ? "Didn't upload: use Retry below" : p ? "Uploading…" : "Picture"}
        </span>
      )}
    </NodeViewWrapper>
  );
}

export const QuestionPictureNode = Node.create({
  name: "questionPicture",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return { id: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-picture") } };
  },
  parseHTML() {
    return [{ tag: "div[data-picture]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", { "data-picture": HTMLAttributes.id }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PictureView);
  },
});
