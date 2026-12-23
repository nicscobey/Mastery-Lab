import { AreaShapes } from "@/app/ui/picture-pins";
import { areaTop, type ClickSpec, type MatchSpec, type OrderSpec, type PlacedSpec, type PlacedType, type SortSpec } from "@/lib/placed-answers";
import type { PictureMap } from "@/lib/question-pictures";

// The answers to matching, put in order, sort into groups and click the
// picture, as the teacher looks at them in a list or on a printed key.

export function PlacedKey({ type, spec, pictures }: { type: PlacedType; spec: PlacedSpec; pictures: PictureMap }) {
  const look = "rounded-md bg-accent-50 px-3 py-1.5 text-sm text-accent-900";
  if (type === "click") {
    const s = spec as ClickSpec;
    const picture = pictures[s.picture];
    return (
      <div className="relative w-full max-w-md overflow-hidden rounded-lg border border-slate-300" style={{ aspectRatio: `${picture?.width ?? 4} / ${picture?.height ?? 3}` }} data-testid="placed-key">
        {picture?.url && (
          // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
          <img src={picture.url} alt={picture.alt || "The picture students click"} className="absolute inset-0 size-full" />
        )}
        <AreaShapes areas={s.areas} />
        {s.areas.map((a, i) => {
          const [x, y] = areaTop(a);
          return a.label ? (
            <span key={i} className="absolute rounded-md border-[1.5px] border-accent-700 bg-white px-1.5 text-sm font-semibold whitespace-nowrap text-slate-900" style={{ left: `${x}%`, top: `${y}%`, transform: `translate(-50%, ${y > 12 ? "-100%" : "0"})` }}>
              {a.label}
            </span>
          ) : null;
        })}
      </div>
    );
  }
  if (type === "match") {
    const s = spec as MatchSpec;
    return (
      <ul className={look} data-testid="placed-key">
        {s.items.map((item, i) => (
          <li key={item}>
            {item} = {s.answers[i]}
          </li>
        ))}
        {s.extra.length > 0 && <li className="text-slate-700">Extra wrong answers: {s.extra.join(", ")}</li>}
      </ul>
    );
  }
  if (type === "order") {
    return (
      <ol className={`${look} list-inside list-decimal`} data-testid="placed-key">
        {(spec as OrderSpec).items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ol>
    );
  }
  const s = spec as SortSpec;
  return (
    <ul className={look} data-testid="placed-key">
      {s.groups.map((g) => (
        <li key={g.name}>
          <span className="font-semibold">{g.name}:</span> {g.items.join(", ") || "nothing"}
        </li>
      ))}
      {s.extra.length > 0 && <li className="text-slate-700">Fits no group: {s.extra.join(", ")}</li>}
    </ul>
  );
}
