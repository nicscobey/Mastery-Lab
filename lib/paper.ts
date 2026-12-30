// Where a page ends on paper, for showing the handout as it prints
// (app/ui/paper-pages.tsx). Pure, and unit-tested in lib/test/paper.test.ts.

/** A letter page at 96 dots an inch, with half-inch margins, as the browser prints it. */
export const PAGE = { width: 816, height: 1056, margin: 48 };

/** Something kept whole on one page: how far down it is if nothing moves, and how tall. `withNext`: a heading, never last on a page. */
export type Piece = { top: number; height: number; withNext?: boolean };
/** Where something on a slide starts and ends, from the slide's top. */
export type Line = { top: number; bottom: number };
export type Sheet = { top: number; height: number };

/**
 * How far each piece moves down to start the next page, and the sheets behind
 * them, `gap` apart. A piece taller than a page starts one, and that sheet is
 * drawn as long as it needs.
 */
export function paginate(pieces: Piece[], bottom: number, gap: number): { pushes: number[]; sheets: Sheet[] } {
  const { height, margin } = PAGE;
  const sheets: Sheet[] = [{ top: 0, height }];
  const pushes: number[] = [];
  let moved = 0;
  const last = () => sheets[sheets.length - 1];
  pieces.forEach((p, i) => {
    const top = p.top + moved;
    // A heading goes with what's under it.
    let need = p.height;
    for (let at = i; pieces[at].withNext && pieces[at + 1]; at++) need = pieces[at + 1].top + pieces[at + 1].height - p.top;
    const start = last().top + margin;
    let push = 0;
    if (top + need > last().top + last().height - margin + 0.5 && top > start + 2) {
      sheets.push({ top: last().top + last().height + gap, height });
      push = last().top + margin - top;
      moved += push;
    }
    pushes.push(push);
    const end = top + push + p.height + margin;
    if (end > last().top + last().height + 0.5) last().height = end - last().top;
  });
  const end = bottom + moved + margin;
  if (end > last().top + last().height + 0.5) last().height = end - last().top;
  return { pushes, sheets };
}

/**
 * A slide longer than a sheet, as the parts that go on one sheet each: `most`
 * tall at the most, and cut between its lines. Only something taller than a
 * sheet is cut through: a picture, or a table's row, between the lines in it.
 */
export function cutSlide(lines: Line[], tall: number, most: number): { top: number; height: number }[] {
  const parts: { top: number; height: number }[] = [];
  const whole = lines.filter((l) => l.bottom - l.top <= most);
  const cut = (at: number) => whole.some((l) => l.top < at - 0.5 && l.bottom > at + 0.5);
  // The first place under a line that nothing beside it crosses.
  const ends = lines.map((l) => l.bottom).filter((end) => !cut(end)).sort((a, b) => a - b);
  let top = 0;
  while (tall - top > most + 0.5) {
    const end = ends.filter((e) => e > top + 1 && e <= top + most).pop() ?? top + most;
    parts.push({ top, height: end - top });
    top = end;
  }
  parts.push({ top, height: tall - top });
  return parts;
}
