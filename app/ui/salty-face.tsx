import { preload } from "react-dom";
import { SALTY_MOODS, type SaltyMood } from "@/lib/quest";

// Salty's face in practice (docs/review/bigger-salty.md): a picture from his
// lab model that blinks, sways and reacts. Each mood is one strip of three
// squares from the same held pose (scripts/salty-portraits.mjs): as he is,
// eyes shut, and mid-word. The three are laid over each other and CSS shows
// the second for a blink and the third while he "says" a line. No 3D and no
// script runs for it. All of it is motion-safe: with reduced motion he's a
// still picture.

const src = (mood: SaltyMood) => `/practice/salty-${mood}.webp`;
/** "worried" is never shown to a student (lib/quest.ts, reactionMood). */
const USED = SALTY_MOODS.filter((m) => m !== "worried");

/** How he takes a new line: a nod when it's right, a hop for something big, a tilt of the head to think. */
const REACTION: Record<SaltyMood, { frame: string; head: string }> = {
  happy: { frame: "", head: "motion-safe:animate-[salty-nod_1s_ease-in-out]" },
  excited: { frame: "motion-safe:animate-[salty-hop_1.1s_ease-out]", head: "" },
  thinking: { frame: "", head: "motion-safe:animate-[salty-tilt_1.6s_ease-in-out]" },
  confident: { frame: "motion-safe:animate-[salty-in_420ms_ease-out]", head: "" },
  focused: { frame: "", head: "" },
  worried: { frame: "", head: "" },
};

export function SaltyFace({
  mood,
  line,
  className = "",
  testId,
}: {
  mood: SaltyMood;
  /** What he's saying. Null while a question is waiting: then he only blinks, so nothing pulls the eye from the reading. */
  line: string | null;
  /** Its size (it's square). */
  className?: string;
  testId: string;
}) {
  // Every face he may need next, so a new mood shows at once.
  USED.forEach((m) => preload(src(m), { as: "image", fetchPriority: m === mood ? "high" : "low" }));
  const react = line ? REACTION[mood] : { frame: "", head: "" };
  const layer = "absolute inset-0 size-full object-cover";
  return (
    <div
      key={`${mood}:${line}`}
      className={`relative aspect-square shrink-0 overflow-hidden rounded-3xl bg-linear-to-b from-[#c9d6e4] to-[#8fa1b7] shadow-md ring-4 ring-white ${react.frame} ${className}`}
      data-testid={testId}
      data-idle={line ? "lively" : "calm"}
      aria-hidden="true"
    >
      <div className={`absolute inset-0 origin-bottom ${react.head}`}>
        {/* A little larger than the frame, so a sway never shows the picture's edge. */}
        <div className={`absolute inset-0 origin-bottom scale-[1.08] ${line ? "motion-safe:animate-[salty-sway_7s_ease-in-out_infinite]" : ""}`}>
          {/* Plain imgs: next/image would add about 6 KB of script to the practice page. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src(mood)} alt="" decoding="sync" className={`${layer} object-left`} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src(mood)} alt="" decoding="sync" className={`${layer} object-center opacity-0 motion-safe:animate-[salty-blink_5.5s_step-end_1.8s_infinite]`} data-frame="blink" />
          {line && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src(mood)} alt="" decoding="sync" className={`${layer} object-right opacity-0 motion-safe:animate-[salty-talk_1.5s_step-end_150ms]`} data-frame="talk" />
          )}
        </div>
      </div>
    </div>
  );
}
