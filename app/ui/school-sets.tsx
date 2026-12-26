/** On a setting that's the same in every class (docs/many-schools-design.md): why it can't be changed here. */
export function SchoolSets({ children }: { children?: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-box bg-gray px-3 py-2 text-sm text-slate-900" data-testid="school-sets">
      <strong>Your school sets this for every class.</strong> {children ?? "To change it, ask an admin."}
    </p>
  );
}
