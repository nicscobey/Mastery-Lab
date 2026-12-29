// The full editor's own pieces (docs/resources-design.md §1): each one reads
// and writes exactly the HTML the level sanitizer keeps
// (lib/rich-text-levels.ts), so what the editor saves is what's shown.

import { Extension, Mark, mergeAttributes, Node, type Editor } from "@tiptap/core";
import { PROVIDER_LABELS, type EmbedProvider } from "@/lib/embeds";
import { renderMath } from "@/lib/katex-math";
import { drawingSrc, isNoteDrawing, NOTE_DRAWINGS } from "@/lib/note-drawings";
import { ALIGNS, BOX_KINDS, HIGHLIGHTS, TEXT_COLORS } from "@/lib/rich-text-levels";

type Align = (typeof ALIGNS)[number];
export type TextColor = (typeof TEXT_COLORS)[number];
export type HighlightColor = (typeof HIGHLIGHTS)[number];
export type BoxKind = (typeof BOX_KINDS)[number];

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    alignment: { setAlign: (align: Align | null) => ReturnType };
  }
}

const classOf = (el: HTMLElement, prefix: string, list: readonly string[]) =>
  list.find((v) => el.classList.contains(`${prefix}${v}`)) ?? null;

/** Alignment on paragraphs and headings, stored as a class (ta-center), never a style. */
export const Alignment = Extension.create({
  name: "alignment",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          align: {
            default: null,
            parseHTML: (el: HTMLElement) => classOf(el, "ta-", ALIGNS),
            renderHTML: (attrs: { align?: Align | null }) => (attrs.align ? { class: `ta-${attrs.align}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setAlign:
        (align: Align | null) =>
        ({ commands }) =>
          ["paragraph", "heading"].map((t) => commands.updateAttributes(t, { align })).some(Boolean),
    };
  },
});

/** Text color from the fixed palette: <span class="tc-red">. */
export const TextColorMark = Mark.create({
  name: "textColor",
  addAttributes() {
    return { color: { default: "red", parseHTML: (el: HTMLElement) => classOf(el, "tc-", TEXT_COLORS) } };
  },
  parseHTML() {
    return [{ tag: "span", getAttrs: (el: HTMLElement) => (classOf(el, "tc-", TEXT_COLORS) ? null : false) }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", { class: `tc-${HTMLAttributes.color}` }, 0];
  },
});

/**
 * A word students fill in on notes' handout: <span data-fill>. Always the
 * outermost mark, so a word that's partly bold is still one blank.
 */
export const FillMark = Mark.create({
  name: "fill",
  priority: 2000,
  inclusive: false,
  parseHTML() {
    return [{ tag: "span[data-fill]", priority: 100 }];
  },
  renderHTML() {
    return ["span", { "data-fill": "", class: "fill-word" }, 0];
  },
  addKeyboardShortcuts() {
    return { "Mod-Alt-b": () => toggleFill(this.editor) };
  },
});

/** "Make a blank": what's selected, or the word the cursor is in. Again: the blank it's in goes. */
export function toggleFill(editor: Editor): boolean {
  const { from, to, empty, $from } = editor.state.selection;
  const chain = editor.chain().focus();
  if (!empty && editor.isActive("fill")) return chain.unsetMark("fill").run();
  if (empty) {
    // One character for anything that isn't text, so places in it are places in the line.
    const line = $from.parent.textBetween(0, $from.parent.content.size, "\n", " ");
    const before = /[\p{L}\p{N}’'-]*$/u.exec(line.slice(0, $from.parentOffset))![0].length;
    const after = /^[\p{L}\p{N}’'-]*/u.exec(line.slice($from.parentOffset))![0].length;
    if (before + after === 0) return false;
    const { fill } = editor.state.schema.marks;
    // In a blank, or right at the end of one, as after making it.
    const inside = [from, from - 1].find((at) => at >= from - before && at < from + after && editor.state.doc.rangeHasMark(at, at + 1, fill));
    if (inside !== undefined) return chain.setTextSelection(inside + 1).extendMarkRange("fill").unsetMark("fill").setTextSelection(from).run();
    return chain.setTextSelection({ from: from - before, to: from + after }).setMark("fill").setTextSelection(from + after).run();
  }
  // A double-click can take the space after a word too.
  const text = editor.state.doc.textBetween(from, to, "\n", "\u0001");
  const start = from + (text.length - text.trimStart().length);
  const end = to - (text.length - text.trimEnd().length);
  return start < end && chain.setTextSelection({ from: start, to: end }).setMark("fill").setTextSelection(end).run();
}

/** Highlight from the fixed palette: <mark class="hl-yellow">. */
export const HighlightMark = Mark.create({
  name: "highlightColor",
  addAttributes() {
    return { color: { default: "yellow", parseHTML: (el: HTMLElement) => classOf(el, "hl-", HIGHLIGHTS) ?? "yellow" } };
  },
  parseHTML() {
    return [{ tag: "mark" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["mark", { class: `hl-${HTMLAttributes.color}` }, 0];
  },
});

/** A highlight box (Note, Tip, Warning, Safety): an icon and the word, not color alone. */
export const Box = Node.create({
  name: "box",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return { kind: { default: "note", parseHTML: (el: HTMLElement) => classOf(el, "box-", BOX_KINDS) ?? "note" } };
  },
  parseHTML() {
    return [{ tag: "div.box" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", { class: `box box-${HTMLAttributes.kind}` }, 0];
  },
});

/** A drawing on notes' slides, with its words around it. The words can change; the picture and how many there are can't. */
export const DrawingNode = Node.create({
  name: "drawing",
  group: "block",
  content: "paragraph*",
  isolating: true,
  addAttributes() {
    return { name: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-note-drawing") ?? "" } };
  },
  parseHTML() {
    return [{ tag: "div[data-note-drawing]", contentElement: (el: HTMLElement) => el.querySelector<HTMLElement>(".drawing-words") ?? el }];
  },
  renderHTML({ node }) {
    const name = String(node.attrs.name);
    if (!isNoteDrawing(name)) return ["div", { "data-note-drawing": name }, ["div", { class: "drawing-words" }, 0]];
    if (NOTE_DRAWINGS[name].picture === false) return ["div", { "data-note-drawing": name, class: `drawing drawing-${name}` }, 0];
    return [
      "div",
      { "data-note-drawing": name, class: `drawing drawing-${name}` },
      ["img", { src: drawingSrc(name), alt: NOTE_DRAWINGS[name].about, contenteditable: "false", draggable: "false" }],
      ["div", { class: "drawing-words" }, 0],
    ];
  },
});

/** Two columns that stack on a phone. */
export const Columns = Node.create({
  name: "columns",
  group: "block",
  content: "column column",
  defining: true,
  parseHTML() {
    return [{ tag: "div.cols" }];
  },
  renderHTML() {
    return ["div", { class: "cols" }, 0];
  },
});
export const Column = Node.create({
  name: "column",
  content: "block+",
  isolating: true,
  parseHTML() {
    return [{ tag: "div.col" }];
  },
  renderHTML() {
    return ["div", { class: "col" }, 0];
  },
});

/** A collapsible section ("Show answer"): <details><summary>. */
export const Collapsible = Node.create({
  name: "collapsible",
  group: "block",
  content: "collapsibleSummary block+",
  defining: true,
  parseHTML() {
    return [{ tag: "details" }];
  },
  renderHTML() {
    // Always open while editing; students get it closed.
    return ["details", { open: "open" }, 0];
  },
});
export const CollapsibleSummary = Node.create({
  name: "collapsibleSummary",
  content: "inline*",
  defining: true,
  parseHTML() {
    return [{ tag: "summary" }];
  },
  renderHTML() {
    return ["summary", 0];
  },
});

/** In the editor, math shows drawn (or as its LaTeX in red when it can't be). */
function mathView(display: boolean) {
  return ({ node }: { node: { attrs: Record<string, unknown> } }) => {
    const dom = document.createElement(display ? "div" : "span");
    const tex = String(node.attrs.latex ?? "");
    const html = renderMath(tex, display);
    dom.className = display ? "rich-math-block" : "rich-math";
    dom.setAttribute("role", "img");
    dom.setAttribute("aria-label", `Math: ${tex}`);
    dom.title = "Click it, then Math, to change it";
    dom.contentEditable = "false";
    if (html) dom.innerHTML = html;
    else {
      dom.textContent = tex || "(empty math)";
      dom.classList.add("rich-math-broken");
    }
    return { dom };
  };
}

/** Math, stored as LaTeX: inline <span data-math> and block <div data-math-block>. Drawn by a node view. */
export const MathInline = Node.create({
  name: "mathInline",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { latex: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-math") ?? "" } };
  },
  parseHTML() {
    return [{ tag: "span[data-math]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", { "data-math": HTMLAttributes.latex }];
  },
  addNodeView() {
    return mathView(false);
  },
});
export const MathBlock = Node.create({
  name: "mathBlock",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return { latex: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-math-block") ?? "" } };
  },
  parseHTML() {
    return [{ tag: "div[data-math-block]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", { "data-math-block": HTMLAttributes.latex }];
  },
  addNodeView() {
    return mathView(true);
  },
});

/** An embed, stored as data (provider and checked id); STEMwise draws the frame. */
export const EmbedNode = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    const attr = (name: string) => ({ default: null, parseHTML: (el: HTMLElement) => el.getAttribute(name) });
    return {
      provider: attr("data-embed"),
      id: attr("data-id"),
      title: attr("data-title"),
      aspect: attr("data-aspect"),
      start: attr("data-start"),
      end: attr("data-end"),
    };
  },
  parseHTML() {
    return [{ tag: "div[data-embed]" }];
  },
  renderHTML({ HTMLAttributes: a }) {
    return [
      "div",
      mergeAttributes(
        { "data-embed": a.provider, "data-id": a.id, "data-aspect": a.aspect ?? "16:9" },
        a.title ? { "data-title": a.title } : {},
        a.start !== null && a.start !== undefined ? { "data-start": String(a.start) } : {},
        a.end !== null && a.end !== undefined ? { "data-end": String(a.end) } : {},
      ),
    ];
  },
  addNodeView() {
    // A card, not the live frame: the editor never loads another site.
    return ({ node }) => {
      const dom = document.createElement("div");
      const provider = node.attrs.provider as EmbedProvider;
      dom.className = "rich-embed-card";
      dom.contentEditable = "false";
      dom.setAttribute("data-testid", "editor-embed");
      const label = PROVIDER_LABELS[provider] ?? "Embed";
      dom.textContent = node.attrs.title ? `${label}: ${node.attrs.title}` : label;
      return { dom };
    };
  },
});
