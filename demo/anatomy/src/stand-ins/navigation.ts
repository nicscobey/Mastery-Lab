import { useSyncExternalStore } from "react";
// Stands in for next/navigation: the demo is one page, and its address is after the #.
export const HOME = "";
const listen = (l: () => void) => { window.addEventListener("hashchange", l); return () => window.removeEventListener("hashchange", l); };
export const where = () => window.location.hash.slice(1);
export const useWhere = () => useSyncExternalStore(listen, where, () => HOME);
export const goTo = (to: string) => { window.location.hash = to; };
/** "lab/dissection-arm-bones?mode=guided": what's after the ?. */
export const useSearchParams = () => new URLSearchParams(useWhere().split("?")[1] ?? "");
const home = () => goTo(HOME);
const router = { push: home, replace: home, back: home, forward() {}, refresh() {}, prefetch() {} };
export const useRouter = () => router;
export const usePathname = () => "/";
