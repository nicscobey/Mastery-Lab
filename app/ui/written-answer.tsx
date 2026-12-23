"use client";

import { RichTextEditor } from "@/app/ui/rich-text-editor";
import { richTextClass } from "@/app/ui/rich-text";
import { answerHtml, countWords, wordLine, wordsAsked, type PaperAsk, type WrittenAsk, type WrittenGiven } from "@/lib/graded-answers";
import { plainToRichText, richTextToPlain } from "@/lib/rich-text";

// A question the teacher grades, on the student's paper and wherever the
// answer is read (docs/review/question-types.md, part 5).

/** The box: words and simple formatting, with the word count under it. */
export function WrittenAnswerInput({
  ask,
  value,
  onChange,
  disabled,
  saved,
}: {
  ask: WrittenAsk;
  value: WrittenGiven | null;
  onChange: (next: WrittenGiven | null) => void;
  disabled: boolean;
  /** Nothing waiting to be saved. */
  saved: boolean;
}) {
  const text = value?.text ?? "";
  const line = wordLine(countWords(text), ask);
  const asked = wordsAsked(ask);
  return (
    <div className="mt-3 select-text" data-own-words data-testid="written-answer">
      <RichTextEditor
        answer
        label={asked ? `Your answer (${asked.charAt(0).toLowerCase()}${asked.slice(1)})` : "Your answer"}
        value={value?.html ?? plainToRichText(text)}
        spellCheck={ask.spell}
        disabled={disabled}
        onChange={(html) => {
          const plain = richTextToPlain(html);
          onChange(plain ? { text: plain, html } : null);
        }}
        testId="written"
      />
      <p className={`mt-1 text-sm ${line.off ? "font-medium text-amber-800" : "text-slate-600"}`} data-testid="word-count">
        {text && (saved ? "✓ Saved · " : "Saving… · ")}
        {line.text}
      </p>
    </div>
  );
}

/** Done on paper: what to write on the page, and a box to tick when it's done. */
export function OnPaperInput({ number, done, upload, onChange, disabled }: { number: number; /** They add photos after they submit. */ upload: boolean; done: boolean; onChange: (done: boolean) => void; disabled: boolean }) {
  return (
    <div className="mt-3 rounded-lg border-[1.5px] border-box p-4" data-testid="on-paper">
      <p className="font-semibold text-slate-900">Answer this one on paper</p>
      <p className="mt-0.5 text-slate-700">Label it Question {number}. {upload ? "You’ll take a photo of the page after you submit." : "Hand the page to your teacher at the end."}</p>
      <label className="mt-3 flex min-h-9 items-center gap-2 text-slate-900">
        <input type="checkbox" checked={done} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-4" />I did this one
      </label>
    </div>
  );
}

/** What a student gave, as it's read back. */
export function GivenAnswer({ ask, given, own = false }: { ask: PaperAsk | WrittenAsk; given: unknown; /** The student reading their own. */ own?: boolean }) {
  if ("how" in ask) {
    const files = (given as { files?: number } | null)?.files ?? 0;
    return <p className="text-slate-700">{ask.how === "paper" ? "On paper" : files ? `${files} ${files === 1 ? "page" : "pages"} handed in` : "No file"}</p>;
  }
  const g = given as WrittenGiven | null;
  if (!g?.text) return <p className="text-slate-600">Nothing typed</p>;
  const n = countWords(g.text);
  return (
    <div data-testid="given-answer">
      <div className={`${richTextClass} rounded-md border border-slate-200 bg-white px-3 py-2`} dangerouslySetInnerHTML={{ __html: answerHtml(g.html) || plainToRichText(g.text) }} />
      <p className={`mt-1 text-sm ${!own && wordLine(n, ask).off ? "font-medium text-amber-800" : "text-slate-600"}`}>
        {n.toLocaleString("en-US")} {n === 1 ? "word" : "words"}
        {!own && wordsAsked(ask) && ` · asked for ${wordsAsked(ask)!.toLowerCase()}`}
      </p>
    </div>
  );
}
