import { SUB } from "@/lib/labs/investigation/chem";
import { SUBSTANCES } from "@/lib/labs/investigation/constants";
import { LabDialog } from "../shell/lab-dialog";

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div>
    <h3 className="font-bold text-navy">{title}</h3>
    <div className="mt-1">{children}</div>
  </div>
);

/** The rules and molar masses the case uses, open at any time. */
export function ReferenceSheet({ onClose }: { onClose: () => void }) {
  return (
    <LabDialog title="Reference sheet" onClose={onClose} testId="reference">
      <div className="space-y-4 text-base">
        <Part title="What dissolves in water">
          <ul className="list-disc space-y-1 pl-5">
            <li>Compounds with sodium, potassium or ammonium all dissolve.</li>
            <li>Chlorides dissolve, except with silver, lead or mercury(I).</li>
            <li>Sulfates dissolve, except with a few metals such as barium, calcium and lead.</li>
            <li>Carbonates (CO₃²⁻) don’t dissolve, except with sodium, potassium or ammonium.</li>
            <li>Sugar dissolves. Its molecules are polar.</li>
          </ul>
        </Part>
        <Part title="What conducts">A solution conducts when it has ions that can move. Ionic compounds that dissolve break into ions. Molecular compounds such as sugar stay as whole molecules.</Part>
        <Part title="What bubbles in acid">Carbonates (CO₃²⁻) and bicarbonates (HCO₃⁻) react with acid and make CO₂ gas.</Part>
        <Part title="Flame color">Sodium turns a flame strong yellow. Magnesium doesn’t color it.</Part>
        <Part title="Molar masses">
          <ul className="grid gap-x-6 sm:grid-cols-2">
            {SUBSTANCES.filter((s) => SUB[s].molarMass).map((s) => (
              <li key={s}>
                {SUB[s].formula}: {SUB[s].molarMass} g/mol
              </li>
            ))}
            <li>CO₂: 44.01 g/mol</li>
          </ul>
        </Part>
        <Part title="Grams of one substance to grams of another">Grams → moles (divide by molar mass) → moles of the other (use the coefficients) → grams (multiply by its molar mass).</Part>
      </div>
    </LabDialog>
  );
}
