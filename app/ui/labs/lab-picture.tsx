import type { LabInfo } from "@/lib/labs/registry";

/** A lab's picture: a gradient and an emoji until labs have pictures. */
export function LabPicture({ lab, className = "h-28" }: { lab: LabInfo; className?: string }) {
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br ${lab.picture.from} ${lab.picture.to} ${className}`} aria-hidden>
      <span className="text-5xl drop-shadow">{lab.picture.emoji}</span>
    </div>
  );
}
