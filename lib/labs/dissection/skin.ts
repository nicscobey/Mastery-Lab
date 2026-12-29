// The body's skin (Nic, 2026-12-28): six tones, from very light to very dark,
// the same six on both bodies. One is drawn, each as likely as the others,
// every time the lab is opened, and it stays while the lab is open. None is
// the default. It isn't saved, named or mentioned on the screen, and nothing
// the lab teaches, asks or scores depends on it.

/** `soft`: how much more soft light it's given (tissue.ts), so its shape shows as well as a lighter one's. */
export const SKIN_TONES = [
  { color: "#ebc7af", soft: 0 },
  { color: "#d9a585", soft: 0 },
  { color: "#ba8664", soft: 0.1 },
  { color: "#926248", soft: 0.35 },
  { color: "#66402f", soft: 0.6 },
  { color: "#40271d", soft: 1 },
] as const;

/** `random`: from 0 up to 1. */
export const drawTone = (random: () => number = Math.random) => Math.min(SKIN_TONES.length - 1, Math.floor(random() * SKIN_TONES.length));
/** ?tone=1 to 6, for tests and pictures (development, and a teacher's Preview). Anything else: null. */
export const askedTone = (asked: string | null) => (asked && /^[1-6]$/.test(asked) ? Number(asked) - 1 : null);
