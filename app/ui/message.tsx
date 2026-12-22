// A message on the page: green done, blue good to know, yellow warning, red
// problem. Each has an icon and a border, so color is never the only sign.

type Kind = "good" | "info" | "warn" | "bad";

const ICON: Record<Kind, React.ReactNode> = {
  good: <path d="m4 10.5 4 4 8-9" />,
  info: (
    <>
      <circle cx="10" cy="10" r="8" />
      <path d="M10 9v5M10 6v.1" />
    </>
  ),
  warn: <path d="M10 2.8 18 17H2zM10 8v4M10 14.4v.1" />,
  bad: (
    <>
      <circle cx="10" cy="10" r="8" />
      <path d="M10 5.8v4.8M10 13.9v.1" />
    </>
  ),
};
const INK: Record<Kind, string> = { good: "text-[#00572a]", info: "text-navy", warn: "text-[#573a00]", bad: "text-[#9b1c10]" };

export function MessageIcon({ kind, className = "size-5" }: { kind: Kind; className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${INK[kind]} ${className}`}>
      {ICON[kind]}
    </svg>
  );
}

export function Message({
  kind,
  title,
  children,
  className = "",
  role,
  testId,
}: {
  kind: Kind;
  title?: string;
  children?: React.ReactNode;
  className?: string;
  role?: "alert" | "status";
  testId?: string;
}) {
  return (
    <div role={role} className={`message message-${kind} ${className}`} data-testid={testId}>
      <MessageIcon kind={kind} className="mt-0.5 size-5" />
      <div className="min-w-0 flex-1">
        {title && <p className={`font-bold ${INK[kind]}`}>{title}</p>}
        {children}
      </div>
    </div>
  );
}
