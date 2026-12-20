// Link and File items in a unit's list (U3, docs/units-page-design.md §2):
// the rules shared by the server actions and the screens.

export const LINK_TITLE_MAX = 200;
export const LINK_URL_MAX = 2000;

/**
 * The address to save, or what's wrong with it. A bare "example.com/page"
 * gets "https://" in front; only web addresses (http, https) are taken, and
 * never Canvas: students don't use Canvas.
 */
export function cleanLinkUrl(input: string): { url: string } | { error: string } {
  let raw = input.trim();
  if (!raw) return { error: "Enter the web address." };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { error: "That isn't a web address. Copy it from the browser's address bar." };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { error: "Use a web address that starts with https://." };
  if (!u.hostname.includes(".") && u.hostname !== "localhost") return { error: "That isn't a web address. Copy it from the browser's address bar." };
  if (/(^|\.)instructure\.com$/i.test(u.hostname)) {
    return { error: "That's a Canvas link, and students don't use Canvas. Add the page or file to STEMwise instead." };
  }
  const url = u.toString();
  if (url.length > LINK_URL_MAX) return { error: "That web address is too long." };
  return { url };
}

/** The site's name for the list: "phet.colorado.edu", without "www.". "" if the address can't be read. */
export function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

/** A title from a file's name: "Lab sheet.pdf" → "Lab sheet". */
export function titleFromFileName(name: string): string {
  const t = name.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_]+/g, " ").trim();
  return (t || name).slice(0, LINK_TITLE_MAX);
}

/** The page that opens a File item, for its teacher and its class's students. */
export const unitFilePath = (noteId: string) => `/files/${noteId}`;
