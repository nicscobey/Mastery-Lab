import { usedColor } from "@/lib/schools";

// A school's color in place of STEMwise's navy, on the whole page (app/look.css
// uses var(--color-navy) everywhere). The browser remembers it, so a page that
// loads fresh is the right color from the first moment.

export const COLOR_KEY = "school-color";

const sheet = (c: string) =>
  `:root{--color-navy:${c};--color-brand-700:color-mix(in srgb,${c} 86%,#000);--color-brand-800:color-mix(in srgb,${c} 72%,#000);--color-brand-900:color-mix(in srgb,${c} 58%,#000)}`;

/** Runs while the page is still arriving, before anything is painted. */
export const COLOR_SCRIPT = `try{var c=localStorage.getItem("${COLOR_KEY}");if(/^#[0-9a-f]{6}$/.test(c||"")){var s=new CSSStyleSheet();s.replaceSync(${JSON.stringify(sheet("COLOR"))}.replaceAll("COLOR",c));document.adoptedStyleSheets=[s]}}catch(e){}`;

/** `color`: the school's, as it was picked; null for STEMwise's own. */
export function paintSchool(color: string | null) {
  const c = color && usedColor(color);
  try {
    if (c) localStorage.setItem(COLOR_KEY, c);
    else localStorage.removeItem(COLOR_KEY);
  } catch {
    // Private browsing: the color comes with the page instead.
  }
  if (!c) {
    document.adoptedStyleSheets = [];
    return;
  }
  const s = new CSSStyleSheet();
  s.replaceSync(sheet(c));
  document.adoptedStyleSheets = [s];
}
