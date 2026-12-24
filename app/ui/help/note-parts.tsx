import { HELP_ICONS, type HelpKind } from "@/lib/help";

export function HelpKindIcon({ kind }: { kind: HelpKind }) {
  return (
    <svg viewBox="0 0 16 16" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={HELP_ICONS[kind]} />
    </svg>
  );
}

/** "Fixed", "3 people". */
export function HelpTag({ children }: { children: React.ReactNode }) {
  return <span className="shrink-0 rounded-md border border-box bg-white px-1.5 text-xs font-semibold text-navy">{children}</span>;
}
