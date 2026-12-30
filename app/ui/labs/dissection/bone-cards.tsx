import { primaryButtonClass } from "@/app/ui/form-styles";
import { countOf, partsOf, type Bone } from "@/lib/labs/dissection/bones";
import { lower as low, stationsIn } from "@/lib/labs/dissection/practical";
import type { Region } from "@/lib/labs/dissection/region";
import { FarSide, isDone, link, lit, PracticalStart, quiet, QuickCheck, type Checks, type Ready } from "./cards";

// The dissection table's cards for a set of bones (lib/labs/dissection/bones.ts):
// all of them where they sit in the body, and one bone in the hand.

export const the = (b: { name: string }) => `the ${low(b.name)}`;

/** The set where it sits in the body: pick up any bone. */
export function BonesCard({ region, picked, onPick, onPractice, onBody, checks, ready }: { region: Region; /** The bones that have been picked up. */ picked: (id: string) => boolean; onPick: (id: string) => void; onPractice: () => void; onBody: () => void; checks: Checks; ready: Ready | null }) {
  const set = region.set!, left = set.filter((b) => !picked(b.id)).length;
  // A class's list can leave out everything here.
  if (!set.length) return (
    <div data-testid="bones-card">
      <button type="button" className={`${link} -ml-3`} onClick={onBody}>‹ Back to the whole body</button>
      <h2 className="text-xl font-bold text-white">Nothing to learn here</h2>
      <p className="mt-1 text-[15px] leading-snug">None of {low(region.name)} are on your class’s bone list. If this lab was assigned to you, tell your teacher.</p>
    </div>
  );
  const missed = ready ? set.filter((b) => b.check && !isDone(b.check, checks.gave(b.id))) : [];
  return (
    <div data-testid="bones-card">
      <button type="button" className={`${link} -ml-3`} onClick={onBody}>‹ Back to the whole body</button>
      <p className="text-sm text-[#a9cddd]">{region.name}</p>
      <h2 className="text-xl font-bold text-white">{left ? "Pick up a bone" : "You’ve picked up every bone"}</h2>
      <p className="mt-1 text-[15px] leading-snug">{left ? "Click a bone, or choose it here. Take them in any order." : region.bottom}</p>
      {missed.map((b) => <QuickCheck key={b.id} check={b.check!} gave={checks.gave(b.id)} onAnswer={(c) => checks.answer(b.id, c)} />)}
      {ready && <PracticalStart ready={ready} asks={stationsIn(region)} about="these bones" back="the bones" />}
      <ul className="mt-3 grid gap-1.5" aria-label="Bones">
        {set.map((b) => (
          <li key={b.id}>
            <button type="button" className={`${quiet} flex w-full items-center justify-between gap-2 text-left`} onClick={() => onPick(b.id)}>
              <span>{b.name}<span className="font-normal text-[#a9cddd]">{b.parts.length ? `, ${countOf(b.parts)}` : ""}</span></span>
              {picked(b.id) && <span className="text-[#6fe9ab]"><span aria-hidden>✓</span><span className="sr-only">picked up</span></span>}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className={`${quiet} mt-3 w-full`} onClick={onPractice}>Practice these bones</button>
    </div>
  );
}

/** One bone in the hand: what it is, and its key parts. */
export function BoneCard({ bone, part, onPart, onBack, checks, far, onShow, next }: { bone: Bone; /** The part that's chosen. */ part: string | null; onPart: (id: string | null) => void; onBack: () => void; checks: Checks; far: boolean; onShow: () => void; /** The next one that hasn't been picked up. */ next: { name: string; go: () => void } | null }) {
  const bones = bone.parts.filter((p) => p.bone).length;
  const inGold = !bones ? "Key parts, in gold on the bone" : bones === bone.parts.length ? "The bones in this group, in gold" : "Bones and key parts, in gold";
  return (
    <div data-testid="bone-card" data-bone={bone.id}>
      <button type="button" className={`${link} -ml-3`} title="Press M" onClick={onBack}>‹ Put it back</button>
      <h2 className="text-2xl font-bold text-white">{bone.name}</h2>
      <p className="mt-1 text-[15px] leading-snug">{bone.says}</p>
      {bone.parts.length > 0 && (
        <>
          <p className="mt-3 text-sm font-semibold text-[#ffd98a]">{inGold}</p>
          <ul className="mt-1 grid gap-1.5" aria-label={inGold.split(",")[0]}>
            {bone.parts.map((p) => (
              <li key={p.id}>
                <button type="button" aria-pressed={part === p.id} data-part={p.id} className={`${part === p.id ? lit : quiet} w-full text-left`} onClick={() => onPart(part === p.id ? null : p.id)}>
                  <span className="block text-[15px]">{p.name}</span>
                  <span className="block font-normal leading-snug">{p.job}.</span>
                </button>
                {part === p.id && far && <FarSide onShow={onShow} />}
              </li>
            ))}
          </ul>
        </>
      )}
      {bone.check && <QuickCheck key={bone.id} check={bone.check} gave={checks.gave(bone.id)} onAnswer={(c) => checks.answer(bone.id, c)} />}
      {next && <button type="button" title="Press N" className={`${primaryButtonClass} mt-4`} onClick={next.go}>Next bone: {low(next.name)}</button>}
    </div>
  );
}

/** Whether there's a part to name in this set at all. */
export const hasParts = (r: Region) => partsOf(r).length > 0;
