// Answer choices (K1, docs/canvas-import-phase-2-design.md step 1): 2 to 20,
// lettered A to T everywhere. The database checks the same limits.

export const MIN_CHOICES = 2;
export const MAX_CHOICES = 20;
export const CHOICE_LETTERS = "ABCDEFGHIJKLMNOPQRST";
export const choiceLetter = (i: number) => CHOICE_LETTERS[i] ?? String(i + 1);
/** Past this many choices the editor says, quietly, that long lists are harder to read. */
export const LONG_CHOICE_LIST = 10;
