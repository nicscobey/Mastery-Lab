"use client";

import { useEffect, useId, useRef, useState } from "react";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { richTextClass } from "@/app/ui/rich-text";
import { plainToRichText, RICH_TEXT_MAX_LENGTH, safeImageUrl, safeLinkUrl, sanitizeRichText } from "@/lib/rich-text";

// The rich-text editor (docs/one-page-builder-design.md §4.2): one editor for
// instructions everywhere. A contentEditable box with a toolbar of real
// buttons; the browser's own editing commands do the formatting, and every
// change is sanitized (lib/rich-text.ts) before it's handed to onChange, so
// the parent only ever saves safe HTML. Pasting from Google Docs or Word keeps
// bold, italic, lists and links, and drops everything else.
//
// Keyboard: Ctrl/⌘+B, I and U format; Ctrl/⌘+K adds a link; Tab leaves the
// box (it doesn't indent). Images are added by address (https) for now;
// uploading comes with Resources.

type Command = "bold" | "italic" | "underline" | "subscript" | "superscript" | "insertUnorderedList" | "insertOrderedList";

const BUTTONS: { command: Command; label: string; text: React.ReactNode; className?: string }[] = [
  { command: "bold", label: "Bold", text: "B", className: "font-bold" },
  { command: "italic", label: "Italic", text: "I", className: "italic font-serif" },
  { command: "underline", label: "Underline", text: "U", className: "underline" },
  { command: "subscript", label: "Subscript", text: <>x<sub>2</sub></> },
  { command: "superscript", label: "Superscript", text: <>x<sup>2</sup></> },
  { command: "insertUnorderedList", label: "Bulleted list", text: "• List" },
  { command: "insertOrderedList", label: "Numbered list", text: "1. List" },
];

type Panel = { kind: "link" | "image"; range: Range | null } | null;

export function RichTextEditor({
  label,
  value,
  onChange,
  onBlur,
  placeholder,
  describedBy,
  testId,
}: {
  /** The visible label above the box. */
  label: string;
  /** The starting HTML; later changes from the parent are not applied (the box keeps what's typed). */
  value: string;
  onChange: (html: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  describedBy?: string;
  testId?: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Set<Command>>(() => new Set());
  const [empty, setEmpty] = useState(() => !sanitizeRichText(value));
  const [length, setLength] = useState(() => sanitizeRichText(value).length);
  const [panel, setPanel] = useState<Panel>(null);
  const [initial] = useState(() => sanitizeRichText(value));

  // The starting content goes in once; after that the box is the source.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.innerHTML = initial;
    try {
      document.execCommand("styleWithCSS", false, "false");
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch {
      // Older browsers: tags are still mapped by the sanitizer.
    }
  }, [initial]);

  // Which buttons are on for the selection.
  useEffect(() => {
    const update = () => {
      const el = box.current;
      const sel = document.getSelection();
      if (!el || !sel || !sel.anchorNode || !el.contains(sel.anchorNode)) return;
      const on = new Set<Command>();
      for (const b of BUTTONS) {
        try {
          if (document.queryCommandState(b.command)) on.add(b.command);
        } catch {
          // Not supported: shown off.
        }
      }
      setActive((prev) => (prev.size === on.size && [...on].every((c) => prev.has(c)) ? prev : on));
    };
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, []);

  const emit = () => {
    const el = box.current;
    if (!el) return;
    const html = sanitizeRichText(el.innerHTML);
    setEmpty(!html);
    setLength(html.length);
    onChange(html);
  };

  const run = (command: Command | "createLink" | "insertHTML" | "unlink" | "insertText", arg?: string) => {
    box.current?.focus();
    if ((command === "subscript" || command === "superscript") && leaveAtCaret(command === "subscript" ? "SUB" : "SUP")) {
      emit();
      return;
    }
    document.execCommand(command, false, arg);
    emit();
  };

  /**
   * Turning subscript or superscript off with nothing selected: Chromium
   * keeps typing inside the <sub>, so the caret moves just past it instead
   * (onto an invisible character the sanitizer drops).
   */
  const leaveAtCaret = (tag: "SUB" | "SUP"): boolean => {
    const el = box.current;
    const sel = document.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    let node: Node | null = sel.anchorNode;
    while (node && node !== el && node.nodeName !== tag) node = node.parentNode;
    if (!node || node === el) return false;
    const after = document.createTextNode("\u200b");
    node.parentNode?.insertBefore(after, node.nextSibling);
    const range = document.createRange();
    range.setStart(after, 1);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    setActive((prev) => {
      const next = new Set(prev);
      next.delete(tag === "SUB" ? "subscript" : "superscript");
      return next;
    });
    return true;
  };

  const saveRange = (): Range | null => {
    const sel = document.getSelection();
    if (!sel || sel.rangeCount === 0 || !box.current?.contains(sel.anchorNode)) return null;
    return sel.getRangeAt(0).cloneRange();
  };
  const restoreRange = (range: Range | null) => {
    const el = box.current;
    if (!el) return;
    el.focus();
    const sel = document.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    if (range) sel.addRange(range);
    else {
      const end = document.createRange();
      end.selectNodeContents(el);
      end.collapse(false);
      sel.addRange(end);
    }
  };

  const tooLong = length > RICH_TEXT_MAX_LENGTH;
  const labelId = `${id}-label`;

  return (
    <div data-testid={testId}>
      <span id={labelId} className="block text-sm font-medium text-slate-700">
        {label}
      </span>
      <div className="mt-1 rounded-lg border border-slate-300 bg-white shadow-xs focus-within:border-brand-500 focus-within:outline-2 focus-within:outline-brand-500/30">
        <div role="toolbar" aria-label={`${label}: formatting`} aria-controls={`${id}-box`} className="flex flex-wrap gap-1 border-b border-slate-200 px-2 py-1.5">
          {BUTTONS.map((b) => (
            <button
              key={b.command}
              type="button"
              aria-label={b.label}
              title={b.label}
              aria-pressed={active.has(b.command)}
              // Keep the selection in the box.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(b.command)}
              className={`min-w-8 rounded px-2 py-1 text-xs text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-500 aria-pressed:bg-brand-100 aria-pressed:text-brand-900 ${b.className ?? ""}`}
            >
              {b.text}
            </button>
          ))}
          <button
            type="button"
            title="Link (Ctrl+K)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setPanel({ kind: "link", range: saveRange() })}
            className="rounded px-2 py-1 text-xs text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-500"
          >
            Link
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setPanel({ kind: "image", range: saveRange() })}
            className="rounded px-2 py-1 text-xs text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-500"
          >
            Image
          </button>
        </div>
        {panel && (
          <InsertPanel
            key={panel.kind}
            kind={panel.kind}
            onCancel={() => {
              restoreRange(panel.range);
              setPanel(null);
            }}
            onInsert={(url, text) => {
              const range = panel.range;
              setPanel(null);
              restoreRange(range);
              if (panel.kind === "image") {
                run("insertHTML", sanitizeRichText(`<img src="${attr(url)}" alt="${attr(text)}">`).replace(/^<p>|<\/p>$/g, ""));
              } else if (range && !range.collapsed) {
                run("createLink", url);
              } else {
                run("insertHTML", `<a href="${attr(url)}">${esc(text || url)}</a>&nbsp;`);
              }
            }}
          />
        )}
        <div className="relative">
          {empty && placeholder && (
            <span aria-hidden="true" className="pointer-events-none absolute top-2 left-3 text-sm text-slate-400">
              {placeholder}
            </span>
          )}
          <div
            ref={box}
            id={`${id}-box`}
            role="textbox"
            aria-multiline="true"
            aria-labelledby={labelId}
            aria-describedby={describedBy}
            aria-invalid={tooLong || undefined}
            contentEditable
            suppressContentEditableWarning
            data-testid={testId ? `${testId}-box` : undefined}
            className={`min-h-28 px-3 py-2 outline-none ${richTextClass}`}
            onInput={emit}
            onBlur={() => {
              // Tidy what the browser wrote (the caret isn't here now).
              const el = box.current;
              if (el) {
                const html = sanitizeRichText(el.innerHTML);
                if (el.innerHTML !== html) el.innerHTML = html;
              }
              onBlur?.();
            }}
            onPaste={(e) => {
              e.preventDefault();
              const html = e.clipboardData.getData("text/html");
              const text = e.clipboardData.getData("text/plain");
              if (html) run("insertHTML", sanitizeRichText(html));
              else if (text.includes("\n")) run("insertHTML", plainToRichText(text));
              else run("insertText", text);
            }}
            onDrop={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setPanel({ kind: "link", range: saveRange() });
              }
            }}
          />
        </div>
      </div>
      {tooLong && (
        <p className="mt-1 text-xs font-medium text-red-700" role="alert">
          This is too long to save. Shorten it a little.
        </p>
      )}
    </div>
  );
}

function esc(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function attr(text: string) {
  return esc(text).replace(/"/g, "&quot;");
}

function InsertPanel({
  kind,
  onInsert,
  onCancel,
}: {
  kind: "link" | "image";
  onInsert: (url: string, text: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div
      role="group"
      aria-label={kind === "link" ? "Add a link" : "Add an image"}
      className="flex flex-wrap items-end gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <label className="min-w-48 flex-1 text-xs font-medium text-slate-700">
        {kind === "link" ? "Link address" : "Image address (https://…)"}
        <input
          autoFocus
          type="url"
          className={inputClass}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-describedby={error ? `${id}-error` : undefined}
          aria-invalid={Boolean(error) || undefined}
          placeholder={kind === "link" ? "https://" : "https://…/picture.png"}
        />
      </label>
      <label className="min-w-40 flex-1 text-xs font-medium text-slate-700">
        {kind === "link" ? "Text to show (optional)" : "Description for screen readers"}
        <input type="text" className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button
        type="button"
        className={primaryButtonClass}
        onClick={() => {
          const withScheme = /^[a-z]+:/i.test(url.trim()) || !url.trim() ? url.trim() : `https://${url.trim()}`;
          const safe = kind === "image" ? safeImageUrl(withScheme) : safeLinkUrl(withScheme);
          if (!safe) {
            setError(kind === "image" ? "Use an image address that starts with https://." : "Use a web address (https://…) or an email (mailto:…).");
            return;
          }
          onInsert(safe, text.trim());
        }}
      >
        {kind === "link" ? "Add link" : "Add image"}
      </button>
      <button type="button" className={secondaryButtonClass} onClick={onCancel}>
        Cancel
      </button>
      {error && (
        <p id={`${id}-error`} className="w-full text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
