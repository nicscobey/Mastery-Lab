import { goTo, HOME } from "./navigation";
// Stands in for next/link: every way out of a lab goes to the demo's start page.
export default function Link({ children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return <a href="#" className={className} onClick={(e) => { e.preventDefault(); goTo(HOME); }}>{children}</a>;
}
