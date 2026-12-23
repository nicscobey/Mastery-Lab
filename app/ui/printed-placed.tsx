import { letter } from "@/lib/print";
import type { ClickAsk, MatchAsk, OrderAsk, PlacedAsk, PlacedType, SortAsk } from "@/lib/placed-answers";
import type { PictureMap } from "@/lib/question-pictures";

// Matching, put in order, sort into groups and click the picture on a printed
// test: answered with letters, numbers, writing and a mark.

const Line = ({ wide = false }: { wide?: boolean }) => <span className={`inline-block shrink-0 border-b border-slate-500 ${wide ? "w-full" : "w-8"}`} aria-hidden />;

export function PrintedPlaced({ type, ask, pictures }: { type: PlacedType; ask: PlacedAsk; pictures: PictureMap }) {
  if (type === "match") {
    const a = ask as MatchAsk;
    return (
      <div className="mt-2 pl-6 text-sm" data-testid="print-match">
        <p className="text-xs italic">Write the letter of the match.{a.again && " A letter can be used more than once."}</p>
        <div className="mt-1 grid grid-cols-2 gap-6">
          <ol className="space-y-1.5">
            {a.items.map((x, i) => (
              <li key={x} className="flex items-baseline gap-2">
                <Line />
                <span>
                  {i + 1}. {x}
                </span>
              </li>
            ))}
          </ol>
          <ol className="space-y-1.5">
            {a.answers.map((x, i) => (
              <li key={x}>
                {letter(i)}. {x}
              </li>
            ))}
          </ol>
        </div>
      </div>
    );
  }
  if (type === "order") {
    const a = ask as OrderAsk;
    return (
      <div className="mt-2 pl-6 text-sm" data-testid="print-order">
        <p className="text-xs italic">
          Number these from 1{a.top && ` (${a.top})`} to {a.items.length}
          {a.bottom && ` (${a.bottom})`}.
        </p>
        <ul className="mt-1 space-y-1.5">
          {a.items.map((x) => (
            <li key={x} className="flex items-baseline gap-2">
              <Line />
              <span>{x}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (type === "sort") {
    const a = ask as SortAsk;
    return (
      <div className="mt-2 pl-6 text-sm" data-testid="print-sort">
        <p className="text-xs italic">Write each item in its group.{a.loose && " Some items may not fit any group."}</p>
        <p className="mt-1">{a.items.join(" · ")}</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {a.groups.map((g) => (
            <div key={g} className="min-h-28 rounded border border-slate-500 p-2">
              <p className="font-semibold">{g}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }
  const a = ask as ClickAsk;
  const picture = pictures[a.picture];
  return (
    <div className="mt-2 pl-6 text-sm" data-testid="print-click">
      <p className="text-xs italic">{a.pins === 1 ? "Mark one spot on the picture with an X." : `Mark ${a.pins} spots on the picture, each with an X.`}</p>
      {picture?.url && (
        // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
        <img src={picture.url} alt={picture.alt} width={picture.width} height={picture.height} className="mt-1 h-auto max-h-96 w-auto max-w-full" />
      )}
    </div>
  );
}
