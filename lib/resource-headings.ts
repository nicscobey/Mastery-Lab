// A resource's table of contents (docs/resources-design.md §4, R3): its h2
// and h3 headings, each given an id the contents can jump to. Works on the
// rendered HTML, so the ids and the list always agree.

/** The headings in rendered HTML that has been through `withHeadingIds`, for its table of contents. */
export function headingsOf(html: string): { level: 2 | 3; text: string; id: string }[] {
  const out: { level: 2 | 3; text: string; id: string }[] = [];
  let n = 0;
  for (const m of html.matchAll(/<h([23])(?:\s[^>]*)?>([\s\S]*?)<\/h\1>/g)) {
    const text = decode(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    n += 1;
    if (text) out.push({ level: Number(m[1]) as 2 | 3, text, id: `section-${n}` });
  }
  return out;
}

/** Gives every h2/h3 an id (section-1, section-2…) so the table of contents can jump to it. */
export function withHeadingIds(rendered: string): string {
  let n = 0;
  return rendered.replace(/<h([23])((?:\s[^>]*)?)>/g, (_all, level: string, attrs: string) => {
    n += 1;
    return `<h${level}${attrs.replace(/\sid="[^"]*"/, "")} id="section-${n}" tabindex="-1">`;
  });
}

function decode(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}
