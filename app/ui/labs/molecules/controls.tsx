"use client";

import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { ELEMENTS, MOLECULE_IDS, MOST_DOMAINS, bondEnds, facingOf, moleculeOf, type Domains, type El, type MoleculeId } from "@/lib/labs/molecules/chem";
import type { Action } from "@/lib/labs/molecules/model";
import { PhoneDisplays } from "../shell/hologram/phone-displays";
import { onStage, type Stage } from "@/lib/labs/molecules/stage";

// Under the table: everything it can do, as buttons, so nothing has
// to be done by clicking a small 3D thing. Only what works right now shows.

export type ControlsProps = {
  stage: Stage;
  /** A card is being answered, or Salty is explaining: look, but don't change anything. */
  locked: boolean;
  onAct: (a: Action) => void;
  /** Turns the table and the model on it (left, right). Null: there's nothing to turn. */
  onTurnModel: ((by: 1 | -1) => void) | null;
  onWarm: () => void;
  warming: boolean;
  /** Guided: the arrows, the field or the warmer aren't part of this step. */
  can: { arrows: boolean; field: boolean; face: boolean; heat: boolean };
  /** The atoms to swap in. */
  dishes: readonly El[];
  /** `what`: "arrows" or "shape", for the button's words. */
  onCheck: { what: string; press: () => void } | null;
  onCloseUp: (() => void) | null;
  /** Free play: choose what's in the light. */
  free: boolean;
  /** What the hologram's displays say. Null while a card is asking. */
  displays: readonly { title: string; value: string | null }[] | null;
};

const ring = "ring-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500";

export function MoleculeControls(props: ControlsProps) {
  const { stage, locked, onAct, can, free } = props;
  const changing = !locked;
  const turning = changing && stage.kind === "pair" && can.face;
  const warmable = changing && stage.kind === "pair" && can.heat && moleculeOf(stage.id).boils !== undefined;
  return (
    <div className="max-w-[31rem] rounded-xl bg-white/92 px-3 py-2.5 shadow-lg ring-1 ring-slate-200" data-testid="live-controls" data-lab-overlay>
      {props.displays && <PhoneDisplays shown={props.displays} />}
      {free && <Chooser stage={stage} onAct={onAct} disabled={props.warming} />}
      {stage.kind === "shape" && (
        <div className="flex items-start justify-center gap-6">
          {(["atoms", "pairs"] as const).map((what) => (
            <Counter key={what} what={what} domains={stage.domains} locked={!changing} onAct={onAct} />
          ))}
        </div>
      )}
      {stage.kind === "bond" && changing && props.dishes.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="The atom on the right">
          <span className="text-xs font-semibold text-slate-700">Right atom:</span>
          {props.dishes.map((el) => (
            <button key={el} type="button" aria-pressed={stage.right === el} onClick={() => onAct({ type: "swap", to: el })} className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${ring} ${stage.right === el ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-800 ring-slate-300 hover:bg-slate-50"}`} data-testid={`swap-${el}`}>
              {free ? el : cap(ELEMENTS[el].name)}
            </button>
          ))}
        </div>
      )}
      {stage.kind === "molecule" && changing && can.arrows && <ArrowButtons stage={stage} onAct={onAct} />}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2 first:mt-0">
        {props.onTurnModel && (
          <span className="flex items-center gap-1" role="group" aria-label="Turn the model">
            {([-1, 1] as const).map((by) => (
              <button key={by} type="button" onClick={() => props.onTurnModel!(by)} aria-label={by === -1 ? "Turn the model left" : "Turn the model right"} className={`${smallSecondaryButtonClass} min-w-9`} data-testid={by === -1 ? "model-left" : "model-right"}>
                {by === -1 ? "↺" : "↻"}
              </button>
            ))}
            <span className="text-xs text-slate-600 max-2xl:hidden">Turn (or drag the table)</span>
          </span>
        )}
        {stage.kind === "molecule" && changing && can.field && (
          <button type="button" role="switch" aria-checked={stage.field} onClick={() => onAct({ type: "field", on: !stage.field })} className={stage.field ? smallSecondaryButtonClass : primaryButtonClass} data-testid="field-switch">
            {stage.field ? "Turn off the field" : "Turn on the field"}
          </button>
        )}
        {turning && (
          <button type="button" onClick={() => onAct({ type: "turn" })} disabled={props.warming} className={facingOf(moleculeOf(stage.id), stage.turn) === "opposite" ? smallSecondaryButtonClass : primaryButtonClass} data-testid="turn-second">
            Turn the right molecule
          </button>
        )}
        {warmable && (
          <button type="button" onClick={props.onWarm} disabled={props.warming} className={primaryButtonClass} data-testid="warm">
            {props.warming ? "Warming…" : stage.heated ? "Cool them down" : "Warm them up"}
          </button>
        )}
        {props.onCloseUp && (
          <button type="button" onClick={props.onCloseUp} className={smallSecondaryButtonClass} data-testid="close-up">
            Look closer
          </button>
        )}
        {props.onCheck && changing && (
          <button type="button" onClick={props.onCheck.press} className={primaryButtonClass} data-testid="check">
            Check<span className="max-sm:sr-only"> my {props.onCheck.what}</span>
          </button>
        )}
      </div>
    </div>
  );
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function Counter({ what, domains, locked, onAct }: { what: keyof Domains; domains: Domains; locked: boolean; onAct: (a: Action) => void }) {
  const name = what === "atoms" ? "atom" : "lone pair";
  const button = (type: "add" | "remove") => (
    <button
      type="button"
      aria-label={type === "add" ? `Add one ${name}` : `Take away one ${name}`}
      title={type === "add" ? `Add one ${name}` : `Take away one ${name}`}
      disabled={type === "add" ? domains.atoms + domains.pairs >= MOST_DOMAINS : domains[what] === 0}
      onClick={() => onAct({ type, what })}
      className={`flex h-10 w-10 touch-manipulation items-center justify-center rounded-lg bg-white text-xl font-bold text-brand-700 ring-slate-400 select-none hover:bg-brand-50 disabled:text-slate-300 disabled:ring-slate-200 ${ring}`}
      data-testid={`${type}-${what}`}
    >
      {type === "add" ? "+" : "−"}
    </button>
  );
  return (
    <div className="text-center" role="group" aria-label={`${name}s`}>
      <p className="text-xs font-semibold text-slate-700">{what === "atoms" ? "Atoms" : "Lone pairs"}</p>
      <div className="mt-1 flex items-center justify-center gap-1">
        {!locked && button("remove")}
        <span className="min-w-8 text-center text-2xl font-bold text-slate-900 tabular-nums" aria-live="polite" data-testid={`count-${what}`}>
          {domains[what]}
        </span>
        {!locked && button("add")}
      </div>
    </div>
  );
}

/** Each bond's arrow, as a button that goes round: none, toward the outer atom, toward the center. */
function ArrowButtons({ stage, onAct }: { stage: Extract<Stage, { kind: "molecule" }>; onAct: (a: Action) => void }) {
  const m = moleculeOf(stage.id);
  const alike = new Map<El, number>();
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Bond dipole arrows">
      <span className="text-xs font-semibold text-slate-700">Arrows:</span>
      {m.bonds.map((b, i) => {
        const nth = (alike.get(b.to) ?? 0) + 1;
        alike.set(b.to, nth);
        const a = stage.arrows[i];
        const [left, right] = bondEnds(m, b.to);
        const which = `${left}–${right} bond${m.bonds.filter((x) => x.to === b.to).length > 1 ? ` ${nth}` : ""}`;
        return (
          <button key={i} type="button" onClick={() => onAct({ type: "arrow", bond: i })} aria-label={`${which}: ${a === 0 ? "no arrow" : `arrow toward ${a === 1 ? b.to : m.center}`}. Press to change.`} className={`min-h-9 rounded-lg px-2.5 text-sm font-semibold ${ring} ${a === 0 ? "bg-white text-slate-800 ring-slate-300 hover:bg-slate-50" : "bg-amber-50 text-amber-950 ring-amber-500"}`} data-testid={`arrow-${i}`}>
            {left} <span aria-hidden>{a === 0 ? "–" : (a === 1) === (right === b.to) ? "⟶" : "⟵"}</span> {right}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- free play

const KINDS: { kind: Stage["kind"]; name: string; start: () => Stage }[] = [
  { kind: "shape", name: "Shapes", start: () => onStage.shape() },
  { kind: "bond", name: "One bond", start: () => onStage.bond("H", "Cl") },
  { kind: "molecule", name: "A molecule", start: () => onStage.molecule("h2o") },
  { kind: "pair", name: "Two molecules", start: () => onStage.pair("h2o") },
];

function Chooser({ stage, onAct, disabled }: { stage: Stage; onAct: (a: Action) => void; disabled: boolean }) {
  const show = (s: Stage) => onAct({ type: "show", stage: s });
  const select = "min-h-9 rounded-lg border border-slate-400 bg-white px-2 text-sm font-medium text-slate-900";
  return (
    <div className="mb-2 flex flex-wrap items-center justify-center gap-1.5 border-b border-slate-200 pb-2">
      {KINDS.map((k) => (
        <button key={k.kind} type="button" disabled={disabled} aria-pressed={stage.kind === k.kind} onClick={() => stage.kind !== k.kind && show((stage.kind === "molecule" || stage.kind === "pair") && (k.kind === "molecule" || k.kind === "pair") ? onStage[k.kind](stage.id) : k.start())} className={`min-h-9 rounded-lg px-2.5 text-sm font-semibold ${ring} ${stage.kind === k.kind ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-800 ring-slate-300 hover:bg-slate-50"}`} data-testid={`free-${k.kind}`}>
          {k.name}
        </button>
      ))}
      {(stage.kind === "molecule" || stage.kind === "pair") && (
        <select aria-label="Molecule" disabled={disabled} className={select} value={stage.id} onChange={(e) => show(onStage[stage.kind](e.target.value as MoleculeId))} data-testid="free-molecule-id">
          {MOLECULE_IDS.map((id) => (
            <option key={id} value={id}>
              {moleculeOf(id).formula}, {moleculeOf(id).name}
            </option>
          ))}
        </select>
      )}
      {stage.kind === "bond" && (
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          Left atom:
          <select className={select} value={stage.left} onChange={(e) => show(onStage.bond(e.target.value as El, stage.right))} data-testid="free-left">
            {(Object.keys(ELEMENTS) as El[]).filter((el) => !ELEMENTS[el].metal).map((el) => (
              <option key={el}>{el}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
