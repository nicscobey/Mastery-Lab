// Where a long run of a Word file is cut into pages: Word marks its own page
// breaks, but other apps (Google Docs) don't, so what's taller than a page is
// cut between two lines of text. Plain numbers, so it's tested without a browser.

export type Cut = {
  /** Where it starts in the section, and how much of it. */
  from: number;
  height: number;
  /** Where it goes on the page. */
  at: number;
};

/** A row with at most this many marked pixels is between lines (a table's side lines still cross it). */
const QUIET = 8;
/** How far up from the page's end to look for one. */
const LOOK_BACK = 0.4;

export function cutPages({
  width,
  total,
  pageHeight,
  top,
  bottom,
  pixels,
}: {
  width: number;
  total: number;
  pageHeight: number;
  /** The page's margins. */
  top: number;
  bottom: number;
  /** The colors (RGBA) of some rows, one pixel for each of the page's. */
  pixels: (from: number, height: number) => Uint8ClampedArray;
}): Cut[] {
  if (total <= pageHeight + 1) return [{ from: 0, height: total, at: 0 }];
  const room = Math.floor(pageHeight - top - bottom);
  // Margins that leave no room: straight cuts.
  if (room < pageHeight * 0.2) {
    return Array.from({ length: Math.ceil(total / pageHeight) }, (_, i) => ({ from: i * pageHeight, height: Math.min(pageHeight, total - i * pageHeight), at: 0 }));
  }
  const end = total - bottom;
  const cuts: Cut[] = [];
  let from = top;
  while (end - from > 1) {
    let height = Math.min(room, end - from);
    if (from + height < end - 1) {
      const back = Math.floor(room * LOOK_BACK);
      const data = pixels(from + height - back, back);
      for (let y = back - 1; y >= 0; y--) {
        if (marked(data, width, y) <= QUIET) {
          height -= back - 1 - y;
          break;
        }
      }
    }
    cuts.push({ from, height, at: top });
    from += height;
  }
  // The margins hold the header and footer, and the last line's tails.
  cuts[0] = { from: 0, height: cuts[0].height + top, at: 0 };
  cuts[cuts.length - 1].height += bottom;
  return cuts;
}

function marked(data: Uint8ClampedArray, width: number, y: number): number {
  let n = 0;
  for (let i = y * width * 4, stop = i + width * 4; i < stop; i += 4) {
    if (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235) n++;
  }
  return n;
}
