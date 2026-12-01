import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-semibold text-white">
        M
      </span>
      <span className="text-[15px] font-semibold tracking-tight text-slate-900">
        Mastery Lab
      </span>
    </Link>
  );
}
