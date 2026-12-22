import Link from "next/link";

/** `onDark`: white, for the navy menu and the navy bar on phones. */
export function Logo({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link href="/" className="flex min-h-11 items-center gap-2.5">
      <span
        className={`flex size-8 items-center justify-center rounded-lg text-sm font-bold ${
          onDark ? "bg-white text-navy" : "bg-navy text-white"
        }`}
      >
        S
      </span>
      <span className={`text-lg font-bold tracking-tight ${onDark ? "text-white" : "text-ink"}`}>STEMwise</span>
    </Link>
  );
}
