import type { ReactNode } from "react";
import { RichContent } from "@/app/ui/rich-content";
import { sectionsOf, type HandoutPart, type Writing } from "@/lib/made-notes";
import { fillBox, fillTyped, type FileMap } from "@/lib/rich-render";

// The page notes made here turn into (docs/made-notes-design.md): each slide's
// title at the left, as the question it answers, and its notes beside it. The
// same page is the handout, with lines to fill in, and the answer key. Inside
// `.handout-print` (app/ui/paper-pages.tsx) it looks as it does on paper.

export function Handout({ title, parts, files, answers, print = false, writing, typing = false, testId = "handout", onRow }: { title: string; parts: HandoutPart[]; files: FileMap; answers: boolean; /** On paper, where a video is its link. */ print?: boolean; /** A student's own, by slide. */ writing?: Writing; /** To type in; as typed otherwise. */ typing?: boolean; testId?: string; /** Something over a row, for its teacher. */ onRow?: (slideId: string) => ReactNode }) {
  return (
    <div className="handout" data-testid={testId}>
      <div className="handout-top" data-keep="next">
        <p className="handout-title">
          {title}
          {answers && <span className="font-normal"> · Answer key</span>}
        </p>
        {!answers && <p className="handout-name">Name ____________________________ Period ______ Date ____________</p>}
      </div>
      {sectionsOf(parts).map((s, i) => (
        <section key={i} aria-label={s.section || undefined}>
          {s.section && <h2 className="handout-section" data-keep="next">{s.section}</h2>}
          {s.parts.map((p) => (
            <div key={p.id} className="handout-row" data-slide={p.id} data-keep="row" data-testid={testId === "handout" ? "handout-row" : undefined}>
              <h3 className="handout-ask">{p.title}</h3>
              <div className="min-w-0">
                <RichContent
                  html={p.html}
                  files={files}
                  print={print}
                  fill={
                    writing &&
                    ((n, width) => {
                      const typed = writing[p.id]?.fills[n] ?? "";
                      return typing ? fillBox(n, width, typed) : typed ? fillTyped(width, typed) : `<span class="fill-line" style="width: ${width}ch"></span>`;
                    })
                  }
                />
                {p.kind === "question" &&
                  (answers ? (
                    p.answer && (
                      <div className="handout-answer">
                        <p className="font-bold">Answer</p>
                        <RichContent html={p.answer} files={files} print={print} />
                      </div>
                    )
                  ) : writing && typing ? (
                    // Nothing is filled in by the browser. Safari heeds that only from a form around the box.
                    <form autoComplete="off">
                      <textarea data-written autoComplete="off" rows={3} maxLength={5000} defaultValue={writing[p.id]?.written} aria-label={`Your answer: ${p.title || "question"}`} className="box-input mt-1 block w-full p-2 text-sm" />
                    </form>
                  ) : writing?.[p.id]?.written.trim() ? (
                    <p className="text-sm whitespace-pre-line">{writing[p.id].written}</p>
                  ) : (
                    <div className="handout-lines" role="img" aria-label="Lines to write your answer on">
                      <span />
                      <span />
                      <span />
                    </div>
                  ))}
              </div>
              {onRow?.(p.id)}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
