"use client";

import { smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { leftCount, order, pieceText, pretty, speciesOf, tally, type EqId } from "@/lib/labs/balancing/chem";
import { FREE, canChange, canDouble, hintText, nameOf, resultText, type StageAction } from "@/lib/labs/balancing/stage";
import type { BalanceApi } from "./scene";

// The equation, with − and + under each formula: how a student builds the
// plan. The counts sit under it on a phone, where the card is out of the way.

export const hasButtons = (api: BalanceApi) => !api.guided || api.need !== null;

const round = "flex h-8 w-9 items-center justify-center rounded-md text-lg leading-none font-bold ring-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 max-sm:h-11 max-sm:w-10";

export function BalanceButtons({ api, act, also }: { api: BalanceApi; act: (a: StageAction) => void; also?: React.ReactNode }) {
  const { stage } = api.bench;
  const { need, guided } = api;
  const { eq, n, ran } = stage;
  const list = speciesOf(eq);
  const split = leftCount(eq);
  const hidden = api.off.includes("counts");
  const rows = tally(eq, n);
  const counts = order(eq).map((p) => rows.find((t) => t.piece === p)!);
  const says = hintText(stage) ?? (ran && need?.to !== "subscript" ? resultText(stage) : null);
  const steppers = !need || need.to === "match" || need.to === "solve";
  // Four substances: one row on a phone too, or the buttons would cover the window.
  const many = list.length > 3;
  const cell = (i: number) => {
    const free = canChange(need, i);
    const f = pretty(list[i].formula);
    return (
      <div key={i} className={`flex flex-col items-center ${many ? "max-sm:min-w-0 max-sm:flex-1" : ""}`}>
        <span className={`text-lg font-bold whitespace-nowrap text-slate-900 ${many ? "max-sm:text-[13px] max-sm:tracking-tight" : "max-sm:text-base"}`} data-testid={`term-${i}`}>
          {n[i] > 1 && <span className="text-brand-700">{n[i]} </span>}
          {f}
        </span>
        <span className={`max-w-24 text-center text-xs leading-tight text-slate-600 ${many ? "max-sm:hidden" : "max-sm:max-w-20"}`}>{list[i].name}</span>
        {steppers && (
          <span className={`mt-1 flex gap-1 ${many ? "max-sm:w-full max-sm:gap-0.5" : ""}`}>
            {(["less", "more"] as const).map((type) => (
              <button key={type} type="button" disabled={!free || (type === "less" && n[i] === 1)} onClick={() => act({ type, i })} aria-label={type === "less" ? `One less ${f}. Now ${n[i]}` : `One more ${f}. Now ${n[i]}`} className={`${round} ${many ? "max-sm:w-auto max-sm:min-w-0 max-sm:flex-1" : ""} ${free ? "bg-white text-brand-800 ring-brand-300 hover:bg-brand-50 disabled:text-slate-300 disabled:ring-slate-200" : "bg-slate-100 text-slate-300 ring-slate-200"}`} data-testid={`${type}-${i}`}>
                {type === "less" ? "−" : "+"}
              </button>
            ))}
          </span>
        )}
      </div>
    );
  };
  const sign = (t: string, key: string) => (
    <span key={key} className={`pt-0.5 text-lg font-bold text-slate-700 ${many ? "max-sm:-mx-0.5 max-sm:pt-0 max-sm:text-sm" : ""}`}>
      {t}
    </span>
  );
  return (
    <div className="space-y-2">
      {!guided && (
        <label className="flex items-center justify-center gap-2 border-b border-slate-200 pb-2 text-xs font-semibold text-slate-700">
          Reaction:
          <select className="min-h-9 max-w-64 rounded-lg border border-slate-400 bg-white px-2 text-sm font-medium text-slate-900" value={eq === "peroxide" ? "water" : eq} onChange={(e) => act({ type: "choose", eq: e.target.value as EqId })} data-testid="free-equation">
            {FREE.map((id) => (
              <option key={id} value={id}>
                {nameOf(id)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className={`flex items-start justify-center gap-x-2.5 gap-y-1.5 max-sm:gap-x-1 ${many ? "sm:flex-wrap" : "flex-wrap"}`} role="group" aria-label="The equation">
        {list.flatMap((_, i) => [...(i === split ? [sign("→", "arrow")] : i > 0 ? [sign("+", `plus-${i}`)] : []), cell(i)])}
      </div>
      {steppers && !hidden && (
        <div className={`flex flex-wrap items-center justify-center gap-1.5 text-xs ${guided ? "sm:hidden" : ""}`} data-testid="count-chips">
          <span className="font-semibold text-slate-600">left | right:</span>
          {counts.map((t) => (
            <span key={t.piece} className={`rounded-md px-1.5 py-0.5 font-semibold ring-1 ${t.left === t.right ? "bg-green-50 text-[#006b30] ring-green-300" : "bg-amber-50 text-amber-900 ring-amber-300"}`}>
              {pieceText(t.piece)} {t.left} | {t.right} {t.left === t.right ? "✓" : "≠"}
            </span>
          ))}
        </div>
      )}
      {says && (
        <p className={`mx-auto max-w-md rounded-lg px-2.5 py-1.5 text-center text-sm ${stage.hint ? "bg-sky-50 text-sky-950 ring-1 ring-sky-200" : "bg-slate-100 text-slate-800"}`} role="status" data-testid="bench-says">
          {says}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {steppers && guided && (
          <button type="button" onClick={() => act({ type: "hint" })} className="min-h-9 px-1 text-sm font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900" data-testid="bench-how">
            {stage.hint === 1 ? "Show me more" : "Show me how"}
          </button>
        )}
        {(need?.to === "subscript" || (!guided && eq === "water")) && (
          <button type="button" onClick={() => act({ type: "subscript" })} className={guided ? "min-h-9 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700" : smallSecondaryButtonClass} data-testid="write-h2o2">
            Write H₂O₂ instead
          </button>
        )}
        {canDouble(need) && (
          <button type="button" onClick={() => act({ type: "double" })} className={smallSecondaryButtonClass} data-testid="double">
            Double everything
          </button>
        )}
        {need?.to !== "subscript" && need?.to !== "match" && (
          <button type="button" onClick={() => act({ type: "run" })} className="min-h-9 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 max-sm:min-h-11" data-testid="react">
            React
          </button>
        )}
        {also}
      </div>
    </div>
  );
}
