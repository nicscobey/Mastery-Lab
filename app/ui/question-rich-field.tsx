"use client";

import type { Editor } from "@tiptap/react";
import { useCallback, useRef, useState } from "react";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { newBlankKey } from "@/app/ui/editor/blank-node";
import { MAX_BLANKS } from "@/lib/blanks-answer";
import { PictureCard, type PictureActions } from "@/app/ui/picture-text-field";
import { plainFromRich, richFromPlain, richPictureIds } from "@/lib/question-rich";
import type { RichLevel } from "@/lib/rich-text-levels";

// Question text, explanations and feedback in the editor (R1b,
// docs/resources-design.md §1a). Text written before R1b opens as rich text
// with the same words, lines and pictures. The form gets two fields: the
// plain version (name: words, with each picture as its [[picture:<id>]]
// line, as before) and the rich one (name_html). Each picture in the text has
// its card under the box: Describe it, Retry, Replace, Remove.

export function QuestionRichField({
  name,
  label,
  initialText,
  initialHtml,
  pictures,
  where,
  level = "question",
  maxLength = 50_000,
  placeholder,
  onChange,
  testId,
  blanks,
}: {
  name: string;
  label: string;
  initialText: string;
  initialHtml?: string | null;
  pictures?: PictureActions;
  /** "question" or "explanation": the pictures' names ("Picture 1 in the question"). */
  where: string;
  level?: RichLevel;
  maxLength?: number;
  placeholder?: string;
  /** The plain version (with picture lines) and the rich one, as they change. */
  onChange?: (plain: string, html: string) => void;
  testId?: string;
  /** Question text that holds blanks (K3): their keys as they change, and whether "Make a blank" shows. `onWord`: one was made from a selected word. */
  blanks?: { onKeys: (keys: string[]) => void; onWord: (key: string, word: string) => void; canAdd: boolean; count: number };
}) {
  const [start] = useState(() => initialHtml || richFromPlain(initialText, level));
  const [html, setHtml] = useState(start);
  const editor = useRef<Editor | null>(null);
  const replacing = useRef<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const setEditor = useCallback((e: Editor | null) => {
    editor.current = e;
  }, []);
  const plain = plainFromRich(html, level);
  const ids = richPictureIds(html);

  /** Every place a picture is, in document order. */
  function positionsOf(id: string): number[] {
    const at: number[] = [];
    editor.current?.state.doc.descendants((node, pos) => {
      if (node.type.name === "questionPicture" && node.attrs.id === id) at.push(pos);
    });
    return at;
  }
  function removePicture(id: string) {
    const e = editor.current;
    if (!e) return;
    const tr = e.state.tr;
    for (const pos of positionsOf(id).reverse()) {
      const node = tr.doc.nodeAt(pos);
      if (node) tr.delete(pos, pos + node.nodeSize);
    }
    e.view.dispatch(tr);
    pictures?.forget(id);
  }
  function replacePicture(oldId: string, newId: string) {
    const e = editor.current;
    if (!e) return;
    const tr = e.state.tr;
    for (const pos of positionsOf(oldId)) tr.setNodeMarkup(pos, undefined, { id: newId });
    e.view.dispatch(tr);
  }
  function move(id: string, step: -1 | 1) {
    const e = editor.current;
    const [pos] = positionsOf(id);
    if (!e || pos === undefined) return;
    const node = e.state.doc.nodeAt(pos);
    if (!node) return;
    const $pos = e.state.doc.resolve(pos);
    const index = $pos.index();
    const parent = $pos.parent;
    const target = index + step;
    if (target < 0 || target >= parent.childCount) return;
    const other = parent.child(target);
    const tr = e.state.tr.delete(pos, pos + node.nodeSize);
    const insertAt = step < 0 ? pos - other.nodeSize : pos + other.nodeSize;
    tr.insert(insertAt, node);
    e.view.dispatch(tr);
  }

  const wrap = useRef<HTMLDivElement>(null);

  return (
    <div className="space-y-2" ref={wrap}>
      <input type="hidden" name={name} value={plain} />
      <input type="hidden" name={`${name}_html`} value={html} />
      <FullEditor
        label={label}
        value={start}
        level={level}
        maxLength={maxLength}
        placeholder={placeholder}
        pictures={pictures}
        editorRef={setEditor}
        testId={testId}
        onBlanks={blanks?.onKeys}
        onChange={(next) => {
          setHtml(next);
          onChange?.(plainFromRich(next, level), next);
        }}
      />
      {blanks?.canAdd && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={`${secondaryButtonClass} mt-0`}
            disabled={blanks.count >= MAX_BLANKS}
            // The blank goes where the cursor was. A mouse press keeps the
            // focus in the question, so typing right after the click (even
            // on a busy computer) lands in the text, not on this button.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const e = editor.current;
              if (!e) return;
              const key = newBlankKey();
              const { from, to } = e.state.selection;
              // A selected word becomes the blank's right answer.
              const word = e.state.doc.textBetween(from, to, " ").trim();
              if (word && word.length <= 200) blanks.onWord(key, word);
              e.chain().focus().insertContent({ type: "blank", attrs: { key } }).run();
            }}
            data-testid="add-blank"
          >
            Make a blank
          </button>
          <span className="text-xs text-slate-500">
            {blanks.count >= MAX_BLANKS ? "A question can have up to 20 blanks." : "Select a word first, and it becomes the right answer. Or type two underscores ( __ )."}
          </span>
        </div>
      )}
      {pictures && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={`${secondaryButtonClass} mt-0`}
            // The editor's own picture input: the picture goes where the cursor was.
            onClick={() => wrap.current?.querySelector<HTMLInputElement>("input[data-picture-input]")?.click()}
            data-testid={`add-picture-${name}`}
          >
            Add picture
          </button>
          <span className="text-xs text-slate-500">Or paste or drag a picture into the text.</span>
        </div>
      )}
      {pictures && ids.length > 0 ? (
        <div className="space-y-2">
          {ids.map((id, i) => (
            <PictureCard
              key={`${id}-${i}`}
              n={i + 1}
              where={where}
              picture={pictures.pictures[id]}
              first={i === 0}
              last={i === ids.length - 1}
              onAlt={(alt) => pictures.setAlt(id, alt)}
              onRetry={() => pictures.retry(id)}
              onReplace={() => {
                replacing.current = id;
                file.current?.click();
              }}
              onRemove={() => removePicture(id)}
              onMove={(step) => move(id, step)}
            />
          ))}
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              const old = replacing.current;
              if (!f || !old) return;
              const added = pictures.add(f);
              if (!added) return;
              const alt = pictures.pictures[old]?.alt;
              if (alt) pictures.setAlt(added, alt);
              replacePicture(old, added);
              pictures.forget(old);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
