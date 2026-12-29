import { RichContent } from "@/app/ui/rich-content";
import { sectionsOf, type HandoutPart, type Writing } from "@/lib/made-notes";
import { fillBox, fillTyped, type FileMap } from "@/lib/rich-render";

// The page notes made here turn into (docs/made-notes-design.md): each slide's
// title at the left, as the question it answers, and its notes beside it. The
// same page is the handout, with lines to fill in, and the answer key.

export function Handout({ title, parts, files, answers, print = false, writing }: { title: string; parts: HandoutPart[]; files: FileMap; answers: boolean; print?: boolean; /** A student's own, by slide: to type in, or on paper as typed. */ writing?: Writing }) {
  return (
    <div className={`handout ${print ? "handout-print" : ""}`} data-testid="handout">
      <div className="handout-top">
        <p className="handout-title">
          {title}
          {answers && <span className="font-normal"> · Answer key</span>}
        </p>
        {!answers && <p className={print ? "handout-name" : "hidden"}>Name ____________________________ Period ______ Date ____________</p>}
      </div>
      {sectionsOf(parts).map((s, i) => (
        <section key={i} aria-label={s.section || undefined}>
          {s.section && <h2 className="handout-section">{s.section}</h2>}
          {s.parts.map((p) => (
            <div key={p.id} className="handout-row" data-slide={p.id} data-testid="handout-row">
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
                      return !print ? fillBox(n, width, typed) : typed ? fillTyped(width, typed) : `<span class="fill-line" style="width: ${width}ch"></span>`;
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
                  ) : writing && !print ? (
                    <textarea data-written rows={3} maxLength={5000} defaultValue={writing[p.id]?.written} aria-label={`Your answer: ${p.title || "question"}`} className="box-input mt-1 block w-full p-2 text-sm" />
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
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
