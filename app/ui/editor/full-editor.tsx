"use client";
import "katex/dist/katex.min.css";

import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { Placeholder } from "@tiptap/extensions";
import { useId, useState } from "react";
import {
  Alignment,
  Box,
  Collapsible,
  CollapsibleSummary,
  Column,
  Columns,
  EmbedNode,
  HighlightMark,
  MathBlock,
  MathInline,
  TextColorMark,
  type BoxKind,
  type HighlightColor,
  type TextColor,
} from "@/app/ui/editor/extensions";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { readEmbed } from "@/lib/embeds";
import { mathProblem } from "@/lib/katex-math";
import { RICH_LEVEL_MAX_LENGTH, sanitizeRich, type RichLevel } from "@/lib/rich-text-levels";

// The full editor (docs/resources-design.md §1): one editor, three levels.
// Short has the basics; Question adds math, tables and video; Full has
// everything (boxes, columns, collapsible sections, embeds). What it hands to
// onChange is always sanitized for the level (lib/rich-text-levels.ts), so the
// parent only ever saves what the level allows.
//
// Keyboard: Ctrl or ⌘ with B, I, U, K (link), Shift+7 / Shift+8 (lists),
// Z / Shift+Z (undo, redo). Tab moves between table cells and otherwise leaves
// the box.

type Panel = "link" | "embed" | "math" | null;

const COLOR_NAMES: Record<TextColor, string> = { red: "Red", orange: "Orange", green: "Green", blue: "Blue", purple: "Purple", gray: "Gray" };
const HIGHLIGHT_NAMES: Record<HighlightColor, string> = { yellow: "Yellow", green: "Green", blue: "Blue", pink: "Pink" };
const BOX_NAMES: Record<BoxKind, string> = { note: "Note", tip: "Tip", warning: "Warning", safety: "Safety" };

function extensionsFor(level: RichLevel, placeholder: string | undefined) {
  const base = [
    StarterKit.configure({
      heading: { levels: [2, 3] },
      code: false,
      codeBlock: false,
      horizontalRule: level === "full" ? {} : false,
      link: { openOnClick: false, autolink: true, protocols: ["https", "mailto"], HTMLAttributes: { rel: "noopener noreferrer", target: null } },
    }),
    Subscript,
    Superscript,
    Placeholder.configure({ placeholder: placeholder ?? "" }),
  ];
  if (level === "short") return base;
  const question = [...base, MathInline, MathBlock, TableKit.configure({ table: { resizable: false } }), EmbedNode];
  if (level === "question") return question;
  return [...question, TaskList, TaskItem.configure({ nested: true }), Alignment, TextColorMark, HighlightMark, Box, Columns, Column, Collapsible, CollapsibleSummary];
}

export function FullEditor({
  label,
  value,
  onChange,
  onBlur,
  level = "full",
  placeholder,
  describedBy,
  testId,
}: {
  label: string;
  /** The starting HTML; later changes from the parent are not applied. */
  value: string;
  onChange: (html: string) => void;
  onBlur?: () => void;
  level?: RichLevel;
  placeholder?: string;
  describedBy?: string;
  testId?: string;
}) {
  const id = useId();
  const [panel, setPanel] = useState<Panel>(null);
  const [tooLong, setTooLong] = useState(false);
  const editor = useEditor({
    extensions: extensionsFor(level, placeholder),
    content: sanitizeRich(value, level),
    immediatelyRender: false,
    editorProps: {
      attributes: {
        id: `${id}-box`,
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": `${id}-label`,
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        class: "rich-text min-h-32 px-3 py-2 focus:outline-none",
        ...(testId ? { "data-testid": `${testId}-box` } : {}),
      },
    },
    onUpdate: ({ editor: e }) => {
      const html = sanitizeRich(e.getHTML(), level);
      const over = html.length > RICH_LEVEL_MAX_LENGTH[level];
      setTooLong(over);
      if (!over) onChange(html);
    },
    onBlur: () => onBlur?.(),
  });

  return (
    <div className="space-y-1" data-testid={testId}>
      <div id={`${id}-label`} className="text-sm font-medium text-slate-900">
        {label}
      </div>
      <div className="rounded-lg border border-slate-300 bg-white focus-within:border-sky-600 focus-within:ring-2 focus-within:ring-sky-200">
        {editor ? <Toolbar editor={editor} level={level} panel={panel} setPanel={setPanel} labelId={`${id}-label`} /> : <div className="h-10 border-b border-slate-200" aria-hidden />}
        {editor && panel ? <PanelFor editor={editor} panel={panel} level={level} close={() => setPanel(null)} /> : null}
        {editor ? (
          <EditorContent editor={editor} />
        ) : (
          <div className="min-h-32 cursor-progress px-3 py-2 text-slate-500" aria-busy="true">
            Getting ready…
          </div>
        )}
      </div>
      {tooLong ? (
        <p role="alert" className="text-sm text-red-700">
          This is too long to save. Shorten it, or split it into two items.
        </p>
      ) : null}
    </div>
  );
}

function ToolButton({
  label,
  onClick,
  active,
  disabled,
  children,
  shortcut,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  shortcut?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`min-h-9 min-w-9 rounded px-2 text-sm ${active ? "bg-sky-100 text-sky-900" : "text-slate-700 hover:bg-slate-100"} disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor, level, panel, setPanel, labelId }: { editor: Editor; level: RichLevel; panel: Panel; setPanel: (p: Panel) => void; labelId: string }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      sub: e.isActive("subscript"),
      sup: e.isActive("superscript"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      task: e.isActive("taskList"),
      link: e.isActive("link"),
      table: e.isActive("table"),
      block: e.isActive("heading", { level: 2 }) ? "h2" : e.isActive("heading", { level: 3 }) ? "h3" : "p",
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const c = () => editor.chain().focus();
  const full = level === "full";
  const question = level !== "short";
  const toggle = (p: Exclude<Panel, null>) => setPanel(panel === p ? null : p);

  return (
    <div role="toolbar" aria-labelledby={labelId} className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 p-1">
      <label className="sr-only" htmlFor={`${labelId}-style`}>
        Text style
      </label>
      <select
        id={`${labelId}-style`}
        value={state.block}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "p") c().setParagraph().run();
          else c().setHeading({ level: v === "h2" ? 2 : 3 }).run();
        }}
        className="min-h-9 rounded border border-slate-200 bg-white px-1 text-sm"
      >
        <option value="p">Normal text</option>
        <option value="h2">Heading</option>
        <option value="h3">Subheading</option>
      </select>
      <ToolButton label="Bold" shortcut="Ctrl+B" active={state.bold} onClick={() => c().toggleBold().run()}>
        <b>B</b>
      </ToolButton>
      <ToolButton label="Italic" shortcut="Ctrl+I" active={state.italic} onClick={() => c().toggleItalic().run()}>
        <i className="font-serif">I</i>
      </ToolButton>
      <ToolButton label="Underline" shortcut="Ctrl+U" active={state.underline} onClick={() => c().toggleUnderline().run()}>
        <u>U</u>
      </ToolButton>
      <ToolButton label="Strikethrough" active={state.strike} onClick={() => c().toggleStrike().run()}>
        <s>S</s>
      </ToolButton>
      <ToolButton label="Subscript" active={state.sub} onClick={() => c().toggleSubscript().run()}>
        x<sub>2</sub>
      </ToolButton>
      <ToolButton label="Superscript" active={state.sup} onClick={() => c().toggleSuperscript().run()}>
        x<sup>2</sup>
      </ToolButton>
      {full ? (
        <>
          <PaletteSelect
            label="Text color"
            options={COLOR_NAMES}
            onPick={(v) => (v ? c().setMark("textColor", { color: v }).run() : c().unsetMark("textColor").run())}
          />
          <PaletteSelect
            label="Highlight"
            options={HIGHLIGHT_NAMES}
            onPick={(v) => (v ? c().setMark("highlightColor", { color: v }).run() : c().unsetMark("highlightColor").run())}
          />
        </>
      ) : null}
      <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
      <ToolButton label="Bulleted list" shortcut="Ctrl+Shift+8" active={state.bullet} onClick={() => c().toggleBulletList().run()}>
        • List
      </ToolButton>
      <ToolButton label="Numbered list" shortcut="Ctrl+Shift+7" active={state.ordered} onClick={() => c().toggleOrderedList().run()}>
        1. List
      </ToolButton>
      {full ? (
        <ToolButton label="Checklist" active={state.task} onClick={() => c().toggleTaskList().run()}>
          ☐ List
        </ToolButton>
      ) : null}
      {full ? (
        <PaletteSelect
          label="Align"
          options={{ center: "Center", right: "Right", justify: "Justify" }}
          noneLabel="Left"
          onPick={(v) => c().setAlign((v as "center" | "right" | "justify" | null) ?? null).run()}
        />
      ) : null}
      <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
      <ToolButton label="Link" shortcut="Ctrl+K" active={state.link || panel === "link"} onClick={() => toggle("link")}>
        Link
      </ToolButton>
      {question ? (
        <>
          <ToolButton label="Math" active={panel === "math"} onClick={() => toggle("math")}>
            ∑ Math
          </ToolButton>
          <ToolButton label="Table" active={state.table} onClick={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
            Table
          </ToolButton>
          <ToolButton label={full ? "Embed" : "Video"} active={panel === "embed"} onClick={() => toggle("embed")}>
            {full ? "Embed" : "Video"}
          </ToolButton>
        </>
      ) : null}
      {full ? (
        <>
          <PaletteSelect label="Box" options={BOX_NAMES} noneLabel="No box" onPick={(v) => (v ? c().wrapIn("box", { kind: v }).run() : c().lift("box").run())} />
          <ToolButton
            label="Two columns"
            onClick={() =>
              c()
                .insertContent({
                  type: "columns",
                  content: [
                    { type: "column", content: [{ type: "paragraph" }] },
                    { type: "column", content: [{ type: "paragraph" }] },
                  ],
                })
                .run()
            }
          >
            ▥ Columns
          </ToolButton>
          <ToolButton
            label="Show/hide section"
            onClick={() =>
              c()
                .insertContent({
                  type: "collapsible",
                  content: [
                    { type: "collapsibleSummary", content: [{ type: "text", text: "Show answer" }] },
                    { type: "paragraph" },
                  ],
                })
                .run()
            }
          >
            ▸ Section
          </ToolButton>
        </>
      ) : null}
      {state.table ? (
        <>
          <ToolButton label="Add row" onClick={() => c().addRowAfter().run()}>
            + Row
          </ToolButton>
          <ToolButton label="Add column" onClick={() => c().addColumnAfter().run()}>
            + Column
          </ToolButton>
          <ToolButton label="Delete row" onClick={() => c().deleteRow().run()}>
            − Row
          </ToolButton>
          <ToolButton label="Delete column" onClick={() => c().deleteColumn().run()}>
            − Column
          </ToolButton>
          <ToolButton label="Delete table" onClick={() => c().deleteTable().run()}>
            Delete table
          </ToolButton>
        </>
      ) : null}
      <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
      <ToolButton label="Undo" shortcut="Ctrl+Z" disabled={!state.canUndo} onClick={() => c().undo().run()}>
        ↶
      </ToolButton>
      <ToolButton label="Redo" shortcut="Ctrl+Shift+Z" disabled={!state.canRedo} onClick={() => c().redo().run()}>
        ↷
      </ToolButton>
    </div>
  );
}

/** A small menu over a fixed palette; picking applies to the selection, then resets. */
function PaletteSelect({ label, options, onPick, noneLabel = "None" }: { label: string; options: Record<string, string>; onPick: (v: string | null) => void; noneLabel?: string }) {
  return (
    <select
      aria-label={label}
      value=""
      onChange={(e) => {
        const v = e.target.value;
        if (v === "") return;
        onPick(v === "none" ? null : v);
      }}
      className="min-h-9 rounded border border-slate-200 bg-white px-1 text-sm"
    >
      <option value="">{label}</option>
      <option value="none">{noneLabel}</option>
      {Object.entries(options).map(([v, name]) => (
        <option key={v} value={v}>
          {name}
        </option>
      ))}
    </select>
  );
}

function PanelFor({ editor, panel, level, close }: { editor: Editor; panel: Exclude<Panel, null>; level: RichLevel; close: () => void }) {
  const [text, setText] = useState(() => (panel === "link" ? ((editor.getAttributes("link").href as string | undefined) ?? "") : ""));
  const [display, setDisplay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const label = panel === "link" ? "Link address" : panel === "math" ? "Math (LaTeX)" : "Link or embed code";
  const hint =
    panel === "link"
      ? "Starts with https://. Leave it empty and press Apply to remove the link."
      : panel === "math"
        ? "For example: x^2 + \\frac{1}{2} or \\ce{H2O}."
        : "Paste a link from YouTube, Google Drive, Docs, Slides, PhET, Desmos and more.";

  const apply = () => {
    setError(null);
    if (panel === "link") {
      const url = text.trim();
      if (!url) {
        editor.chain().focus().extendMarkRange("link").unsetLink().run();
        return close();
      }
      if (!/^(https:\/\/|mailto:)/i.test(url)) return setError("A link has to start with https://.");
      editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
      return close();
    }
    if (panel === "math") {
      const problem = mathProblem(text);
      if (problem) return setError(problem);
      editor
        .chain()
        .focus()
        .insertContent({ type: display ? "mathBlock" : "mathInline", attrs: { latex: text.trim() } })
        .run();
      return close();
    }
    const read = readEmbed(text);
    if (read.kind === "none") return setError(read.error);
    if (read.kind === "link") {
      editor
        .chain()
        .focus()
        .insertContent({ type: "text", text: read.host, marks: [{ type: "link", attrs: { href: read.url } }] })
        .run();
      return close();
    }
    if (level === "question" && !["youtube", "vimeo", "loom", "drive"].includes(read.embed.provider)) {
      return setError("Only videos can go in a question. Use a link for this one.");
    }
    editor
      .chain()
      .focus()
      .insertContent({ type: "embed", attrs: { ...read.embed } })
      .run();
    close();
  };

  return (
    <div className="flex flex-wrap items-end gap-2 border-b border-slate-200 bg-slate-50 p-2" data-testid={`editor-panel-${panel}`}>
      <div className="min-w-0 flex-1">
        <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
          {label}
        </label>
        <input
          id={inputId}
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            } else if (e.key === "Escape") {
              e.preventDefault();
              close();
              editor.commands.focus();
            }
          }}
          aria-describedby={`${inputId}-hint`}
          aria-invalid={error ? true : undefined}
          className={`${inputClass} w-full`}
        />
        <p id={`${inputId}-hint`} className="mt-0.5 text-xs text-slate-600">
          {hint}
        </p>
        {error ? (
          <p role="alert" className="mt-0.5 text-xs text-red-700">
            {error}
          </p>
        ) : null}
      </div>
      {panel === "math" ? (
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={display} onChange={(e) => setDisplay(e.target.checked)} /> On its own line
        </label>
      ) : null}
      <button type="button" onClick={apply} className={primaryButtonClass}>
        {panel === "link" ? "Apply" : "Insert"}
      </button>
      <button
        type="button"
        onClick={() => {
          close();
          editor.commands.focus();
        }}
        className={secondaryButtonClass}
      >
        Cancel
      </button>
    </div>
  );
}
