import { firstLetter, logoPath, usedColor, type SchoolLook } from "@/lib/schools";

/** A school's logo in a white square, or its first letter in its color. Its name is beside it, or on what holds it. */
export function SchoolMark({ look, size = 36 }: { look: Pick<SchoolLook, "name" | "logo" | "color">; size?: number }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-itemline bg-white" style={{ width: size, height: size }}>
      {look.logo ? (
        // A small PNG of ours, already the right size.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoPath(look.logo)} alt="" className="size-full object-contain p-0.5" />
      ) : (
        <span className="font-bold" style={{ color: usedColor(look.color), fontSize: size * 0.45 }}>
          {firstLetter(look.name)}
        </span>
      )}
    </span>
  );
}

/** STEMwise's own. */
export function StemwiseMark({ size = 36 }: { size?: number }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-lg border border-itemline bg-white font-bold" style={{ width: size, height: size, color: "#003260", fontSize: size * 0.45 }}>
      S
    </span>
  );
}
