import type { Region } from "@/lib/labs/dissection/region";
import { LabDialog } from "../shell/lab-dialog";

// Who made the 3D models, as their licenses ask (docs/labs/anatomy-models.md):
// one line in the Menu, and the rest behind it.

const BY = "https://creativecommons.org/licenses/by/4.0/";
const Out = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a className="underline" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

export function CreditLine({ onMore }: { onMore: () => void }) {
  return (
    <p className="text-xs leading-snug text-slate-600" data-testid="credit-line">
      3D models: BodyParts3D, © The Database Center for Life Science licensed under <Out href={BY}>CC Attribution 4.0 International</Out>. Female skin and hip bones: Human Reference Atlas, HuBMAP, <Out href={BY}>CC BY 4.0</Out>. Changed for this lab.{" "}
      <button type="button" className="underline" onClick={onMore}>
        More
      </button>
    </p>
  );
}

export function CreditsDialog({ regions, onClose }: { regions: readonly Region[]; onClose: () => void }) {
  return (
    <LabDialog title="About the 3D models" onClose={onClose} testId="credits">
      <div className="space-y-3 text-[15px] leading-normal">
        <p>
          <b>The body:</b> BodyParts3D, © The Database Center for Life Science, licensed under CC Attribution 4.0 International. <Out href="https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html">Source and license</Out>
        </p>
        <p>
          <b>The female skin and hip bones:</b> Human Reference Atlas 3D Reference Object Library, HuBMAP, licensed under CC BY 4.0. <Out href="https://lod.humanatlas.io/ref-organ/skin-female/v1.3">Source and license</Out>
        </p>
        <p>Changed for this lab: simplified, recolored, resized and laid on a table. The fibers on the muscles are drawn on.</p>
        {regions.map((r) => (
          <p key={r.id}>
            <b>{r.name}:</b> {r.note}
          </p>
        ))}
      </div>
    </LabDialog>
  );
}
