"use client";
import "katex/dist/katex.min.css";

import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import Image from "@tiptap/extension-image";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { Placeholder } from "@tiptap/extensions";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Alignment,
  Box,
  DrawingNode,
  Collapsible,
  CollapsibleSummary,
  Column,
  Columns,
  EmbedNode,
  FillMark,
  HighlightMark,
  MathBlock,
  MathInline,
  TextColorMark,
  toggleFill,
  type BoxKind,
  type HighlightColor,
  type TextColor,
} from "@/app/ui/editor/extensions";
import {
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/app/ui/form-styles";
import { pictureProblem, type PictureActions, type PictureState } from "@/app/ui/picture-text-field";
import { PicturesContext, QuestionPictureNode } from "@/app/ui/editor/question-picture-node";
import { FileCardNode, FilePictureNode, FilesContext, type StoredFile } from "@/app/ui/editor/file-nodes";
import type { FileUploads } from "@/app/ui/use-file-uploads";
import { BlankNode, blankKeys } from "@/app/ui/editor/blank-node";
import { PROVIDER_LABELS, QUESTION_EMBEDS, readEmbed } from "@/lib/embeds";
import { renderRich } from "@/lib/rich-render";
import { mathProblem, renderMath } from "@/lib/katex-math";
import {
  RICH_LEVEL_MAX_LENGTH,
  sanitizeRich,
  type RichLevel,
} from "@/lib/rich-text-levels";

// The full editor (docs/resources-design.md §1): one editor, three levels.
// Short has the basics; Question adds math, tables and video; Full has
// everything (boxes, columns, collapsible sections, embeds). What it hands to
// onChange is always sanitized for the level (lib/rich-text-levels.ts), so the
// parent only ever saves what the level allows.
//
// Keyboard: Ctrl or ⌘ with B, I, U, K (link), Shift+7 / Shift+8 (lists),
// Z / Shift+Z (undo, redo). Tab moves between table cells and otherwise leaves
// the box.

type Panel = "link" | "embed" | "math" | "picture" | null;

const COLOR_NAMES: Record<TextColor, string> = {
  red: "Red",
  orange: "Orange",
  green: "Green",
  blue: "Blue",
  purple: "Purple",
  gray: "Gray",
};
const HIGHLIGHT_NAMES: Record<HighlightColor, string> = {
  yellow: "Yellow",
  green: "Green",
  blue: "Blue",
  pink: "Pink",
};
const BOX_NAMES: Record<BoxKind, string> = {
  note: "Note",
  tip: "Tip",
  warning: "Warning",
  safety: "Safety",
};

// Each level's tools match what lib/rich-text-levels.ts keeps for it.
function extensionsFor(level: RichLevel, placeholder: string | undefined, questionPictures = false, blanks = false) {
  const rich = level !== "short";
  const base = [
    StarterKit.configure({
      heading: rich ? { levels: [2, 3, 4] } : false,
      code: false,
      codeBlock: false,
      blockquote: rich ? {} : false,
      strike: rich ? {} : false,
      orderedList: {},
      horizontalRule: rich ? {} : false,
      link: {
        openOnClick: false,
        autolink: true,
        protocols: ["https", "mailto"],
        HTMLAttributes: { rel: "noopener noreferrer", target: null },
      },
    }),
    Subscript,
    Superscript,
    MathInline,
    Placeholder.configure({ placeholder: placeholder ?? "" }),
  ];
  if (!rich) return base;
  const question = [
    ...base,
    MathBlock,
    TableKit.configure({ table: { resizable: false } }),
    EmbedNode,
    // Question text holds question pictures (by id); everything else, pictures by address.
    questionPictures ? QuestionPictureNode : Image.configure({ inline: false, allowBase64: false }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Alignment,
    TextColorMark,
    HighlightMark,
    Box,
    // Fill in the blanks (K3): blanks in the question text.
    ...(blanks && level === "question" ? [BlankNode] : []),
  ];
  if (level === "question") return question;
  // Files stored in STEMwise (R2): always known at Full, so saved ones survive opening the editor.
  return [...question, FillMark, DrawingNode, Columns, Column, Collapsible, CollapsibleSummary, FilePictureNode, FileCardNode];
}

const NOT_READY = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  sub: false,
  sup: false,
  bullet: false,
  ordered: false,
  task: false,
  link: false,
  fill: false,
  table: false,
  block: "p",
  quote: false,
  inList: false,
  canMerge: false,
  canUndo: false,
  canRedo: false,
};

/** What's saved, drawn the way the editor will show it (embeds as cards), until the editor arrives. */
function notReadyHtml(html: string, pictures?: Record<string, PictureState>, files?: Record<string, StoredFile>): string {
  const shown = pictures
    ? Object.fromEntries(Object.entries(pictures).map(([id, p]) => [id, { url: p.url, width: p.width, height: p.height, alt: p.alt }]))
    : undefined;
  const fileMap = files ? Object.fromEntries(Object.entries(files).map(([id, f]) => [id, { url: f.url, downloadUrl: null, name: f.name, bytes: f.bytes, mime: f.mime }])) : undefined;
  return renderRich(html, "full", renderMath, { pictures: shown, files: fileMap }).replace(
    /<figure class="embed" data-provider="([a-z]+)">[\s\S]*?<\/figure>/g,
    (_m, p: string) => {
      const label =
        PROVIDER_LABELS[p as keyof typeof PROVIDER_LABELS] ?? "Embed";
      return `<div class="rich-embed-card">${label}</div>`;
    },
  );
}

/** The "/" menu: blocks to insert, by level. */
const SLASH_ITEMS: { key: string; label: string; levels: RichLevel[] }[] = [
  { key: "h2", label: "Heading", levels: ["question", "full"] },
  { key: "h3", label: "Subheading", levels: ["question", "full"] },
  {
    key: "bullet",
    label: "Bulleted list",
    levels: ["short", "question", "full"],
  },
  {
    key: "ordered",
    label: "Numbered list",
    levels: ["short", "question", "full"],
  },
  { key: "task", label: "Checklist", levels: ["question", "full"] },
  { key: "quote", label: "Quote", levels: ["question", "full"] },
  { key: "note", label: "Note box", levels: ["question", "full"] },
  { key: "divider", label: "Divider", levels: ["question", "full"] },
  { key: "table", label: "Table", levels: ["question", "full"] },
  { key: "math", label: "Math", levels: ["short", "question", "full"] },
  { key: "picture", label: "Picture", levels: ["question", "full"] },
  { key: "embed", label: "Video or embed", levels: ["question", "full"] },
  { key: "columns", label: "Two columns", levels: ["full"] },
  { key: "section", label: "Show/hide section", levels: ["full"] },
];

const TWO_COLUMNS = {
  type: "columns",
  content: [
    { type: "column", content: [{ type: "paragraph" }] },
    { type: "column", content: [{ type: "paragraph" }] },
  ],
};
const SECTION = {
  type: "collapsible",
  content: [
    {
      type: "collapsibleSummary",
      content: [{ type: "text", text: "Show answer" }],
    },
    { type: "paragraph" },
  ],
};

function runSlash(editor: Editor, key: string, setPanel: (p: Panel) => void) {
  const c = () => editor.chain().focus();
  switch (key) {
    case "h2":
      return c().setHeading({ level: 2 }).run();
    case "h3":
      return c().setHeading({ level: 3 }).run();
    case "bullet":
      return c().toggleBulletList().run();
    case "ordered":
      return c().toggleOrderedList().run();
    case "task":
      return c().toggleTaskList().run();
    case "quote":
      return c().toggleBlockquote().run();
    case "note":
      return c().wrapIn("box", { kind: "note" }).run();
    case "divider":
      return c().setHorizontalRule().run();
    case "table":
      return c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    case "columns":
      return c().insertContent(TWO_COLUMNS).run();
    case "section":
      return c().insertContent(SECTION).run();
    case "math":
    case "picture":
    case "embed":
      return setPanel(key);
  }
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
  pictures,
  singleLine = false,
  compact = false,
  hideLabel = false,
  maxLength,
  editorRef,
  files,
  onBlanks,
  fills = false,
  bare,
}: {
  label: string;
  /** The starting HTML; later changes from the parent are not applied (a new `key` starts over). */
  value: string;
  onChange: (html: string) => void;
  onBlur?: () => void;
  level?: RichLevel;
  placeholder?: string;
  describedBy?: string;
  testId?: string;
  /** Question pictures (R1b): uploads go through P1's uploader and the text keeps each picture's id. */
  pictures?: PictureActions;
  /** One line, as for an answer choice: Enter doesn't start a new one. */
  singleLine?: boolean;
  /** The toolbar shows only while the box is in use (answer choices). */
  compact?: boolean;
  /** The label is read out but not shown (the row says what it is). */
  hideLabel?: boolean;
  /** The most characters the saved HTML may have here (the level's limit otherwise). */
  maxLength?: number;
  /** The editor, once it's ready (for a picture card's Remove and Replace). */
  editorRef?: (editor: Editor | null) => void;
  /** Full level (R2): pictures and files uploaded to STEMwise, and the saved ones' links. */
  files?: FileUploads;
  /** Question text that can hold blanks (K3): the blanks' keys, in order, as they change. */
  onBlanks?: (keys: string[]) => void;
  /** Notes made here: "Make a blank", for words students fill in. */
  fills?: boolean;
  /** Typed right on a slide: no box around it, and its tools go in `tools`, a bar the page has, while they're this box's (`on`). */
  bare?: { tools: HTMLElement | null; on: boolean };
}) {
  const id = useId();
  const [panel, setPanel] = useState<Panel>(null);
  const [tooLong, setTooLong] = useState(false);
  const [slash, setSlash] = useState(false);
  const [initialHtml] = useState(() =>
    notReadyHtml(sanitizeRich(value, level), pictures?.pictures, files?.files),
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileAccept, setFileAccept] = useState("");
  const pictureInput = useRef<HTMLInputElement>(null);
  const [pictureProblemText, setPictureProblemText] = useState<string | null>(null);
  const limit = maxLength ?? RICH_LEVEL_MAX_LENGTH[level];
  // Next.js keeps a page you left and shows it again if you come back, but the
  // editor in it is made anew. It then starts from what was last in it, not
  // from `value`, which is as old as the page.
  const lastText = useRef<string | null>(null);
  const onBlanksNow = useRef(onBlanks);
  useEffect(() => {
    onBlanksNow.current = onBlanks;
  }, [onBlanks]);
  const editor = useEditor({
    extensions: extensionsFor(level, placeholder, Boolean(pictures), Boolean(onBlanks)),
    content: sanitizeRich(value, level),
    immediatelyRender: false,
    editorProps: {
      attributes: {
        id: `${id}-box`,
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": `${id}-label`,
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        class: bare ? "rich-text" : `rich-text ${compact ? "min-h-9" : "min-h-32"} px-3 py-2 focus:outline-none`,
        ...(testId ? { "data-testid": `${testId}-box` } : {}),
      },
      // "/" on an empty line opens the insert menu (the "/" isn't typed).
      // Pictures pasted or dropped into question text are uploaded like "Picture".
      handlePaste: (_view, event) => {
        if (addPictureFiles(event.clipboardData?.files) || addStoredFiles(event.clipboardData?.files)) return true;
        // Pictures pasted from another site: copied into STEMwise once the paste is in.
        if (files && /<img[^>]+src="https?:/i.test(event.clipboardData?.getData("text/html") ?? "")) setTimeout(() => void keepPastedPictures(), 0);
        return false;
      },
      handleDrop: (_view, event) => addPictureFiles((event as DragEvent).dataTransfer?.files) || addStoredFiles((event as DragEvent).dataTransfer?.files),
      handleKeyDown: (view, event) => {
        if (singleLine && event.key === "Enter") return true;
        if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey)
          return false;
        const { $from, empty } = view.state.selection;
        if (
          !empty ||
          $from.parent.type.name !== "paragraph" ||
          $from.parent.content.size !== 0
        )
          return false;
        event.preventDefault();
        setSlash(true);
        return true;
      },
    },
    onBeforeCreate: ({ editor: e }) => {
      if (lastText.current !== null) e.options.content = lastText.current;
    },
    onCreate: ({ editor: e }) => {
      if (onBlanksNow.current) onBlanksNow.current(blankKeys(e.state.doc));
    },
    onUpdate: ({ editor: e }) => {
      if (onBlanksNow.current) onBlanksNow.current(blankKeys(e.state.doc));
      const html = sanitizeRich(e.getHTML(), level);
      lastText.current = html;
      const over = html.length > limit;
      setTooLong(over);
      if (!over) onChange(html);
    },
    onBlur: () => onBlur?.(),
  });

  // Paste and drop handlers run outside React: they read the editor from here.
  const editorNow = useRef<Editor | null>(null);
  useEffect(() => {
    editorNow.current = editor;
    // Words ending in a table or a drawing get an empty line after them with the
    // first change. Make it now: Safari would make it while the cursor is being
    // put in, and stop the page. It isn't the writer's change, so nothing saves,
    // and there's nothing to undo.
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta("preventUpdate", true).setMeta("addToHistory", false));
    editorRef?.(editor);
  }, [editor, editorRef]);

  /** Uploads picture files and puts each in the text where the cursor is; true if any were pictures. */
  function addPictureFiles(files: FileList | null | undefined): boolean {
    if (!pictures || !files || files.length === 0) return false;
    const list = [...files].filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/i.test(f.name));
    if (list.length === 0) return false;
    for (const file of list) {
      const id = pictures.add(file);
      if (!id) {
        setPictureProblemText(pictureProblem(file));
        continue;
      }
      setPictureProblemText(null);
      editorNow.current?.chain().focus().insertContent({ type: "questionPicture", attrs: { id } }).run();
    }
    return true;
  }
  /** Full level: uploads files to STEMwise and puts each where the cursor is (a picture, or a file's card); true if there were any. */
  function addStoredFiles(list: FileList | null | undefined): boolean {
    if (!files || !list || list.length === 0) return false;
    for (const file of [...list]) {
      void files.upload(file).then((r) => {
        if ("problem" in r) {
          setPictureProblemText(r.problem);
          return;
        }
        setPictureProblemText(null);
        const f = r.file;
        editorNow.current
          ?.chain()
          .focus()
          .insertContent(
            r.picture
              ? { type: "filePicture", attrs: { id: f.id, alt: "", caption: "", size: "full", width: f.width ? String(f.width) : null, height: f.height ? String(f.height) : null } }
              : { type: "fileCard", attrs: { id: f.id, name: f.name, bytes: String(f.bytes), mime: f.mime } },
          )
          // The new file stays selected after it goes in; move past it, so the
          // next file (several at once, or one right after) doesn't replace it.
          .command(({ tr }) => {
            if (!(tr.selection instanceof NodeSelection)) return true;
            // Selection.near would pick the file again when nothing follows
            // it, so add an empty line after it to type on.
            const at = tr.selection.to;
            const next = tr.doc.resolve(at).nodeAfter;
            if (!next || !next.isTextblock) tr.insert(at, tr.doc.type.schema.nodes.paragraph.create());
            tr.setSelection(TextSelection.create(tr.doc, at + 1));
            return true;
          })
          .run();
      });
    }
    return true;
  }
  /**
   * Pictures pasted from other sites are copied into STEMwise, so they don't
   * vanish when the site changes. A site that doesn't allow it keeps its
   * link, and the page says so.
   */
  async function keepPastedPictures() {
    const e = editorNow.current;
    if (!files || !e) return;
    const found: { src: string; alt: string }[] = [];
    e.state.doc.descendants((node) => {
      if (node.type.name === "image" && /^https?:/.test(String(node.attrs.src))) found.push({ src: String(node.attrs.src), alt: String(node.attrs.alt ?? "") });
    });
    let kept = 0;
    for (const { src, alt } of found) {
      let blob: Blob | null = null;
      try {
        const r = await fetch(src, { mode: "cors", credentials: "omit" });
        if (r.ok) blob = await r.blob();
      } catch {
        blob = null;
      }
      if (!blob || !blob.type.startsWith("image/")) continue;
      const name = (new URL(src).pathname.split("/").pop() || "picture").slice(0, 100);
      const r = await files.upload(new File([blob], name, { type: blob.type }));
      if ("problem" in r) continue;
      const now = editorNow.current;
      if (!now) return;
      const tr = now.state.tr;
      now.state.doc.descendants((node, pos) => {
        if (node.type.name === "image" && node.attrs.src === src) {
          tr.replaceWith(
            tr.mapping.map(pos),
            tr.mapping.map(pos + node.nodeSize),
            now.schema.nodes.filePicture.create({ id: r.file.id, alt, caption: "", size: "full", width: r.file.width ? String(r.file.width) : null, height: r.file.height ? String(r.file.height) : null }),
          );
        }
      });
      now.view.dispatch(tr);
      kept += 1;
    }
    const left = found.length - kept;
    setPictureProblemText(
      left > 0 ? `${left === 1 ? "1 pasted picture stays" : `${left} pasted pictures stay`} linked to the site it came from (that site doesn't allow copying). Download it and add it with Picture to keep a copy.` : null,
    );
  }
  const chooseStored = (accept: string) => {
    setFileAccept(accept);
    // The accept list changes first, then the chooser opens.
    setTimeout(() => fileInput.current?.click(), 0);
  };
  // Question pictures go straight to the chooser. Stored files (Full level)
  // open the Picture panel: a picture from the computer, or its web address.
  const choosePicture = pictures ? () => pictureInput.current?.click() : undefined;
  const chooseStoredPicture = files ? () => chooseStored("image/png,image/jpeg,image/gif,image/webp") : undefined;
  const chooseFile = files ? () => chooseStored("") : undefined;

  const tools = (
    <>
      {/* Compact (a choice): the toolbar floats above the box while typing in it, so nothing on the page moves when it comes and goes. */}
      <div
        className={
          compact
            ? "absolute right-0 bottom-full left-0 z-20 mb-1 hidden rounded-lg border border-slate-200 bg-white shadow-md group-focus-within:block"
            : undefined
        }
      >
        <Toolbar
          editor={editor}
          level={level}
          panel={panel}
          setPanel={setPanel}
          labelId={`${id}-label`}
          name={`${label}: formatting`}
          onPicture={choosePicture}
          onFile={chooseFile}
          fills={fills}
        />
      </div>
      {editor && panel ? (
        <PanelFor
          key={panel}
          editor={editor}
          panel={panel}
          level={level}
          close={() => setPanel(null)}
          onChoosePicture={chooseStoredPicture}
        />
      ) : null}
      {editor && slash ? (
        <SlashMenu
          level={level}
          onPick={(key) => {
            setSlash(false);
            runSlash(editor, key, (p) => (p === "picture" && choosePicture ? choosePicture() : setPanel(p)));
          }}
          onClose={() => {
            setSlash(false);
            editor.commands.focus();
          }}
        />
      ) : null}
    </>
  );

  return (
    <div className={bare ? "" : "space-y-1"} data-testid={testId}>
      <div id={`${id}-label`} className={hideLabel || bare ? "sr-only" : "text-sm font-medium text-slate-900"}>
        {label}
      </div>
      <div className={bare ? undefined : "group relative min-w-0 flex-1 rounded-lg border border-slate-300 bg-white focus-within:border-sky-600 focus-within:ring-2 focus-within:ring-sky-200"}>
        {bare ? bare.tools && bare.on && createPortal(tools, bare.tools) : tools}
        {editor ? (
          <PicturesContext.Provider value={pictures?.pictures ?? {}}>
            <FilesContext.Provider value={files?.files ?? {}}>
              <EditorContent editor={editor} />
            </FilesContext.Provider>
          </PicturesContext.Provider>
        ) : (
          <div
            className={bare ? "rich-text cursor-progress" : `rich-text ${compact ? "min-h-9" : "min-h-32"} cursor-progress px-3 py-2`}
            aria-busy="true"
            data-testid={testId ? `${testId}-waking` : undefined}
            dangerouslySetInnerHTML={{ __html: initialHtml || "<p><br></p>" }}
          />
        )}
      </div>
      {pictures ? (
        <input
          ref={pictureInput}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid={testId ? `${testId}-picture-file` : undefined}
          data-picture-input=""
          onChange={(e) => {
            addPictureFiles(e.target.files);
            e.target.value = "";
          }}
        />
      ) : null}
      {files ? (
        <input
          ref={fileInput}
          type="file"
          accept={fileAccept || undefined}
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid={testId ? `${testId}-file-input` : undefined}
          onChange={(e) => {
            addStoredFiles(e.target.files);
            e.target.value = "";
          }}
        />
      ) : null}
      {files && files.uploading.length > 0 ? (
        <p role="status" className="text-sm text-slate-600" data-testid={testId ? `${testId}-uploading` : undefined}>
          {files.uploading.map((u) => `Uploading ${u.name}… ${u.percent}%`).join(" · ")}
        </p>
      ) : null}
      {pictureProblemText ? (
        <p role="alert" className="text-sm text-red-700">
          {pictureProblemText}
        </p>
      ) : null}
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
      className={`min-h-9 min-w-9 rounded px-2 text-sm ${active ? "bg-sky-100 text-sky-900" : "text-slate-700 hover:bg-slate-100"} disabled:cursor-not-allowed disabled:text-slate-500`}
    >
      {children}
    </button>
  );
}

function Toolbar({
  editor: maybe,
  level,
  panel,
  setPanel,
  labelId,
  name,
  onPicture,
  onFile,
  fills = false,
}: {
  editor: Editor | null;
  level: RichLevel;
  panel: Panel;
  setPanel: (p: Panel) => void;
  labelId: string;
  /** The toolbar's own name ("Question: formatting"), so it isn't read as the box. */
  name: string;
  /** Question text: "Picture" uploads a file (instead of asking for an address). */
  onPicture?: () => void;
  /** Full level with uploads (R2): "File" attaches a file. */
  onFile?: () => void;
  fills?: boolean;
}) {
  // Before the page wakes up the same toolbar is drawn, switched off, so
  // nothing below it moves when the editor arrives.
  const state =
    useEditorState({
      editor: maybe,
      selector: ({ editor: e }) =>
        !e
          ? NOT_READY
          : {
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
              fill: fills && e.isActive("fill"),
              table: e.isActive("table"),
              block: e.isActive("heading", { level: 2 })
                ? "h2"
                : e.isActive("heading", { level: 3 })
                  ? "h3"
                  : e.isActive("heading", { level: 4 })
                    ? "h4"
                    : "p",
              quote: e.isActive("blockquote"),
              inList: e.isActive("listItem") || e.isActive("taskItem"),
              // Short text has no tables (and no merge command).
              canMerge: level !== "short" && e.can().mergeOrSplit(),
              canUndo: e.can().undo(),
              canRedo: e.can().redo(),
            },
    }) ?? NOT_READY;
  const editor = maybe as Editor;
  const c = () => editor.chain().focus();
  const full = level === "full";
  const question = level !== "short";
  const rich = question;
  const toggle = (p: Exclude<Panel, null>) => setPanel(panel === p ? null : p);

  return (
    <div
      role="toolbar"
      aria-label={name}
      aria-disabled={maybe ? undefined : true}
      className="border-b border-slate-200 p-1"
    >
      <fieldset
        disabled={!maybe}
        className="flex flex-wrap items-center gap-0.5"
      >
        {fills ? (
          <ToolButton label="Make a blank" shortcut="Ctrl+Alt+B" active={state.fill} onClick={() => toggleFill(editor)}>
            <span className="font-semibold">
              <u aria-hidden="true">{"\u2002\u2002\u2002"}</u> Make a blank
            </span>
          </ToolButton>
        ) : null}
        {rich ? (
          <>
            <label className="sr-only" htmlFor={`${labelId}-style`}>
              Text style
            </label>
            <select
              id={`${labelId}-style`}
              value={state.block}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "p") c().setParagraph().run();
                else
                  c()
                    .setHeading({ level: Number(v.slice(1)) as 2 | 3 | 4 })
                    .run();
              }}
              className="min-h-9 rounded border border-slate-200 bg-white px-1 text-sm"
            >
              <option value="p">Normal text</option>
              <option value="h2">Heading</option>
              <option value="h3">Subheading</option>
              <option value="h4">Small heading</option>
            </select>
          </>
        ) : null}
        <ToolButton
          label="Bold"
          shortcut="Ctrl+B"
          active={state.bold}
          onClick={() => c().toggleBold().run()}
        >
          <b>B</b>
        </ToolButton>
        <ToolButton
          label="Italic"
          shortcut="Ctrl+I"
          active={state.italic}
          onClick={() => c().toggleItalic().run()}
        >
          <i className="font-serif">I</i>
        </ToolButton>
        <ToolButton
          label="Underline"
          shortcut="Ctrl+U"
          active={state.underline}
          onClick={() => c().toggleUnderline().run()}
        >
          <u>U</u>
        </ToolButton>
        {rich ? (
          <ToolButton
            label="Strikethrough"
            active={state.strike}
            onClick={() => c().toggleStrike().run()}
          >
            <s>S</s>
          </ToolButton>
        ) : null}
        <ToolButton
          label="Subscript"
          active={state.sub}
          onClick={() => c().toggleSubscript().run()}
        >
          x<sub>2</sub>
        </ToolButton>
        <ToolButton
          label="Superscript"
          active={state.sup}
          onClick={() => c().toggleSuperscript().run()}
        >
          x<sup>2</sup>
        </ToolButton>
        {rich ? (
          <>
            <PaletteSelect
              label="Text color"
              options={COLOR_NAMES}
              onPick={(v) =>
                v
                  ? c().setMark("textColor", { color: v }).run()
                  : c().unsetMark("textColor").run()
              }
            />
            <PaletteSelect
              label="Highlight"
              options={HIGHLIGHT_NAMES}
              onPick={(v) =>
                v
                  ? c().setMark("highlightColor", { color: v }).run()
                  : c().unsetMark("highlightColor").run()
              }
            />
          </>
        ) : null}
        <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
        <ToolButton
          label="Bulleted list"
          shortcut="Ctrl+Shift+8"
          active={state.bullet}
          onClick={() => c().toggleBulletList().run()}
        >
          • List
        </ToolButton>
        <ToolButton
          label="Numbered list"
          shortcut="Ctrl+Shift+7"
          active={state.ordered}
          onClick={() => c().toggleOrderedList().run()}
        >
          1. List
        </ToolButton>
        {rich ? (
          <ToolButton
            label="Checklist"
            active={state.task}
            onClick={() => c().toggleTaskList().run()}
          >
            ☐ List
          </ToolButton>
        ) : null}
        {state.inList ? (
          <>
            <ToolButton
              label="Indent"
              shortcut="Tab"
              onClick={() =>
                c()
                  .sinkListItem(state.task ? "taskItem" : "listItem")
                  .run()
              }
            >
              →
            </ToolButton>
            <ToolButton
              label="Outdent"
              shortcut="Shift+Tab"
              onClick={() =>
                c()
                  .liftListItem(state.task ? "taskItem" : "listItem")
                  .run()
              }
            >
              ←
            </ToolButton>
          </>
        ) : null}
        {rich ? (
          <PaletteSelect
            label="Align"
            options={{ center: "Center", right: "Right", justify: "Justify" }}
            noneLabel="Left"
            onPick={(v) =>
              c()
                .setAlign((v as "center" | "right" | "justify" | null) ?? null)
                .run()
            }
          />
        ) : null}
        <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
        <ToolButton
          label="Link"
          shortcut="Ctrl+K"
          active={state.link || panel === "link"}
          onClick={() => toggle("link")}
        >
          Link
        </ToolButton>
        <ToolButton
          label="Math"
          active={panel === "math"}
          onClick={() => toggle("math")}
        >
          ∑ Math
        </ToolButton>
        {question ? (
          <>
            <ToolButton
              label="Picture"
              active={panel === "picture"}
              onClick={() => (onPicture ? onPicture() : toggle("picture"))}
            >
              Picture
            </ToolButton>
            {onFile ? (
              <ToolButton label="Attach a file" onClick={onFile}>
                File
              </ToolButton>
            ) : null}
            <ToolButton
              label="Quote"
              active={state.quote}
              onClick={() => c().toggleBlockquote().run()}
            >
              “ Quote
            </ToolButton>
            <ToolButton
              label="Divider"
              onClick={() => c().setHorizontalRule().run()}
            >
              ― Divider
            </ToolButton>
            <ToolButton
              label="Table"
              active={state.table}
              onClick={() =>
                c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
              }
            >
              Table
            </ToolButton>
            <ToolButton
              label={full ? "Embed" : "Video"}
              active={panel === "embed"}
              onClick={() => toggle("embed")}
            >
              {full ? "Embed" : "Video"}
            </ToolButton>
            <PaletteSelect
              label="Box"
              options={BOX_NAMES}
              noneLabel="No box"
              onPick={(v) =>
                v ? c().wrapIn("box", { kind: v }).run() : c().lift("box").run()
              }
            />
          </>
        ) : null}
        {full ? (
          <>
            <ToolButton
              label="Two columns"
              onClick={() => c().insertContent(TWO_COLUMNS).run()}
            >
              ▥ Columns
            </ToolButton>
            <ToolButton
              label="Show/hide section"
              onClick={() => c().insertContent(SECTION).run()}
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
            <ToolButton
              label="Add column"
              onClick={() => c().addColumnAfter().run()}
            >
              + Column
            </ToolButton>
            <ToolButton
              label="Delete row"
              onClick={() => c().deleteRow().run()}
            >
              − Row
            </ToolButton>
            <ToolButton
              label="Delete column"
              onClick={() => c().deleteColumn().run()}
            >
              − Column
            </ToolButton>
            <ToolButton
              label="Merge or split cells"
              disabled={!state.canMerge}
              onClick={() => c().mergeOrSplit().run()}
            >
              Merge
            </ToolButton>
            <ToolButton
              label="Delete table"
              onClick={() => c().deleteTable().run()}
            >
              Delete table
            </ToolButton>
          </>
        ) : null}
        <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
        <ToolButton
          label="Undo"
          shortcut="Ctrl+Z"
          disabled={!state.canUndo}
          onClick={() => c().undo().run()}
        >
          ↶
        </ToolButton>
        <ToolButton
          label="Redo"
          shortcut="Ctrl+Shift+Z"
          disabled={!state.canRedo}
          onClick={() => c().redo().run()}
        >
          ↷
        </ToolButton>
      </fieldset>
    </div>
  );
}

/** A small menu over a fixed palette; picking applies to the selection, then resets. */
function PaletteSelect({
  label,
  options,
  onPick,
  noneLabel = "None",
}: {
  label: string;
  options: Record<string, string>;
  onPick: (v: string | null) => void;
  noneLabel?: string;
}) {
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

function PanelFor({
  editor,
  panel,
  level,
  close,
  onChoosePicture,
}: {
  editor: Editor;
  panel: Exclude<Panel, null>;
  level: RichLevel;
  close: () => void;
  /** Full level with stored files: upload a picture from the computer instead of an address. */
  onChoosePicture?: () => void;
}) {
  // Math that's selected (clicked) is edited in place.
  const [editing] = useState(() => {
    const sel = editor.state.selection;
    return panel === "math" &&
      sel instanceof NodeSelection &&
      (sel.node.type.name === "mathInline" ||
        sel.node.type.name === "mathBlock")
      ? sel.node
      : null;
  });
  const [text, setText] = useState(() =>
    panel === "link"
      ? ((editor.getAttributes("link").href as string | undefined) ?? "")
      : editing
        ? String(editing.attrs.latex ?? "")
        : "",
  );
  const [display, setDisplay] = useState(editing?.type.name === "mathBlock");
  const [alt, setAlt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const label =
    panel === "link"
      ? "Link address"
      : panel === "math"
        ? "Math (LaTeX)"
        : panel === "picture"
          ? "Picture address"
          : "Link or embed code";
  const hint =
    panel === "link"
      ? "Starts with https://. Leave it empty and press Apply to remove the link."
      : panel === "math"
        ? "For example: x^2 + \\frac{1}{2} or \\ce{H2O}."
        : panel === "picture"
          ? "A picture's web address, starting with https://."
          : "Paste a link from YouTube, Google Drive, Docs, Slides, PhET, Desmos and more.";

  const apply = () => {
    setError(null);
    if (panel === "link") {
      const url = text.trim();
      if (!url) {
        editor.chain().focus().extendMarkRange("link").unsetLink().run();
        return close();
      }
      if (!/^(https:\/\/|mailto:)/i.test(url))
        return setError("A link has to start with https://.");
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: url })
        .run();
      return close();
    }
    if (panel === "picture") {
      const src = text.trim();
      if (!/^https:\/\/[^\s]+$/i.test(src))
        return setError("A picture's address has to start with https://.");
      if (!alt.trim())
        return setError("Describe the picture for students who can't see it.");
      editor.chain().focus().setImage({ src, alt: alt.trim() }).run();
      return close();
    }
    if (panel === "math") {
      const problem = mathProblem(text);
      if (problem) return setError(problem);
      editor
        .chain()
        .focus()
        .insertContent({
          type: display ? "mathBlock" : "mathInline",
          attrs: { latex: text.trim() },
        })
        .run();
      return close();
    }
    const read = readEmbed(text);
    if (read.kind === "none") return setError(read.error);
    if (read.kind === "link") {
      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: read.host,
          marks: [{ type: "link", attrs: { href: read.url } }],
        })
        .run();
      return close();
    }
    if (
      level === "question" &&
      !QUESTION_EMBEDS.includes(read.embed.provider)
    ) {
      return setError(
        "Only videos and activities (PhET, Desmos, GeoGebra) can go in a question. Use a link for this one.",
      );
    }
    editor
      .chain()
      .focus()
      .insertContent({ type: "embed", attrs: { ...read.embed } })
      .run();
    close();
  };

  return (
    <div
      className="flex flex-wrap items-end gap-2 border-b border-slate-200 bg-slate-50 p-2"
      data-testid={`editor-panel-${panel}`}
    >
      {panel === "picture" && onChoosePicture ? (
        <div className="flex w-full flex-wrap items-center gap-2">
          <button
            type="button"
            className={primaryButtonClass}
            onClick={() => {
              close();
              onChoosePicture();
            }}
            data-testid="editor-picture-upload"
          >
            Choose a picture from your computer
          </button>
          <span className="text-xs text-slate-600">or use one from the web:</span>
        </div>
      ) : null}
      <div className="min-w-0 flex-1">
        <label
          htmlFor={inputId}
          className="block text-xs font-medium text-slate-700"
        >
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
      {panel === "picture" ? (
        <div className="min-w-0 flex-1">
          <label
            htmlFor={`${inputId}-alt`}
            className="block text-xs font-medium text-slate-700"
          >
            Describe it (for students who can&rsquo;t see it)
          </label>
          <input
            id={`${inputId}-alt`}
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
            className={`${inputClass} w-full`}
          />
        </div>
      ) : null}
      {panel === "math" ? (
        <label className="flex items-center gap-1 text-sm">
          <input
            type="checkbox"
            checked={display}
            onChange={(e) => setDisplay(e.target.checked)}
          />{" "}
          On its own line
        </label>
      ) : null}
      <button type="button" onClick={apply} className={primaryButtonClass}>
        {panel === "link" || editing ? "Apply" : "Insert"}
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

/** The "/" menu: a list of blocks to insert; arrow keys move, Enter picks, Escape closes. */
function SlashMenu({
  level,
  onPick,
  onClose,
}: {
  level: RichLevel;
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const items = SLASH_ITEMS.filter((i) => i.levels.includes(level));
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  useEffect(() => {
    list.current?.focus();
  }, []);
  return (
    <div
      className="border-b border-slate-200 bg-slate-50 p-2"
      data-testid="editor-slash-menu"
    >
      <p id={`${listId}-label`} className="text-xs font-medium text-slate-700">
        Insert (↑ ↓ to move, Enter to pick, Esc to close)
      </p>
      <ul
        ref={list}
        role="listbox"
        tabIndex={0}
        aria-labelledby={`${listId}-label`}
        aria-activedescendant={`${listId}-${at}`}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setAt((a) => (a + 1) % items.length);
          else if (e.key === "ArrowUp")
            setAt((a) => (a - 1 + items.length) % items.length);
          else if (e.key === "Enter") onPick(items[at].key);
          else if (e.key === "Escape" || e.key === "Tab") onClose();
          else return;
          e.preventDefault();
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null))
            onClose();
        }}
        className="mt-1 grid grid-cols-2 gap-1 focus:outline-none sm:grid-cols-4"
      >
        {items.map((item, i) => (
          <li
            key={item.key}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === at}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(item.key)}
            className={`cursor-pointer rounded px-2 py-1.5 text-sm ${i === at ? "bg-sky-100 text-sky-900 ring-1 ring-sky-400" : "text-slate-800 hover:bg-slate-100"}`}
          >
            {item.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
