/**
 * The current item is a white block with a green line at its left; the others are white words on navy.
 * Slim: the icon keeps to the top, not the middle: centered, it moved up when its word arrived a moment later.
 */
export function menuItemClass(slim: boolean, active: boolean) {
  return `${
    slim
      ? "flex min-h-13 w-full flex-col items-center gap-1 rounded-lg border-l-4 py-1.5 pr-1 text-center text-[13px] leading-tight"
      : "flex min-h-11 items-center gap-3 rounded-lg border-l-4 pr-3 pl-2 text-base"
  } transition-colors ${active ? "border-greenline bg-white font-bold text-navy" : "border-transparent font-medium text-white hover:bg-white/14"}`;
}
