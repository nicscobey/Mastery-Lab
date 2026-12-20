"use client";

import { Node, nodeInputRule } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { MAX_BLANKS } from "@/lib/blanks-answer";

// A blank in a Fill in the blanks question (K3, design step 2): a chip,
// "[ blank 2 ]", where the student will type or pick. It's saved as
// <span data-blank="2"></span>, carrying only its number; its answers live
// in the teacher-only key, edited in the rows under the question. Blanks are
// numbered in the order they come, and renumber when one moves or goes.
//
// Each blank also has a key the page uses to keep its row with it while the
// teacher edits (never saved): b1, b2… for the ones the question opened with.

let made = 0;
export const newBlankKey = () => `new-${(made += 1)}`;

function BlankView({ node, selected }: ReactNodeViewProps) {
  return (
    <NodeViewWrapper
      as="span"
      className={`mx-0.5 inline-block rounded border border-sky-400 bg-sky-50 px-1.5 text-sm font-medium whitespace-nowrap text-sky-900 ${selected ? "ring-2 ring-sky-500" : ""}`}
      contentEditable={false}
      data-testid="editor-blank"
      aria-label={`Blank ${node.attrs.n}`}
    >
      [ blank {String(node.attrs.n)} ]
    </NodeViewWrapper>
  );
}

/** The blanks in a document, in order: their keys. */
export function blankKeys(doc: PMNode): string[] {
  const keys: string[] = [];
  doc.descendants((node) => {
    if (node.type.name === "blank") keys.push(String(node.attrs.key));
  });
  return keys;
}

export const BlankNode = Node.create({
  name: "blank",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      n: { default: 1, parseHTML: (el: HTMLElement) => Number(el.getAttribute("data-blank")) || 1, renderHTML: () => ({}) },
      key: { default: null, parseHTML: (el: HTMLElement) => `b${el.getAttribute("data-blank")}`, renderHTML: () => ({}) },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-blank]" }];
  },
  renderHTML({ node }) {
    return ["span", { "data-blank": String(node.attrs.n) }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(BlankView);
  },
  addInputRules() {
    // Two underscores become a blank.
    return [nodeInputRule({ find: /__$/, type: this.type, getAttributes: () => ({ key: newBlankKey() }) })];
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("blankNumbers"),
        // Numbers in order, 1 to 20 (a 21st is taken out), and a key for each
        // (a pasted copy gets its own).
        appendTransaction: (trs, _old, state) => {
          if (!trs.some((t) => t.docChanged)) return null;
          const tr = state.tr;
          const seen = new Set<string>();
          const extra: number[] = [];
          let n = 0;
          state.doc.descendants((node, pos) => {
            if (node.type.name !== "blank") return;
            n += 1;
            if (n > MAX_BLANKS) {
              extra.push(pos);
              return;
            }
            let key = node.attrs.key as string | null;
            if (!key || seen.has(key)) key = newBlankKey();
            seen.add(key);
            if (node.attrs.n !== n || node.attrs.key !== key) tr.setNodeMarkup(pos, undefined, { ...node.attrs, n, key });
          });
          for (const pos of extra.reverse()) tr.delete(pos, pos + 1);
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
