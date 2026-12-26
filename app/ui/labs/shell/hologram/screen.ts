// The page's own panels over the hologram table (Salty's bubble, the cards,
// the Menu, the notebook), as dark glass lit from the edge: put `lab-holo` on
// the lab's outer element and add these rules. The panels are the shared
// ones, unchanged; only what their colors mean is different here. Pairs used
// for text keep at least 4.5 to 1.

export const HOLO_CSS = `
/* A finger drags what it touches here; without this the browser takes the drag for scrolling. */
.lab-holo canvas { touch-action: none; }
.lab-holo { color-scheme: dark; color: #eefaff; }
.lab-holo, .lab-holo :is([class^="bg-"], [class*=" bg-"], input) {
  --color-white: #0b1a28;
  --color-slate-50: #102537;
  --color-slate-100: #153047;
  --color-slate-200: #24516c;
  --color-slate-300: #37718f;
  --color-slate-400: #6fa3bb;
  --color-brand-50: #113650;
  --color-brand-100: #174766;
  --color-brand-200: #226586;
  --color-brand-500: #4fd2ff;
  --color-green-50: #0c3424;
  --text-color-slate-300: #a9cddd;
  --text-color-slate-400: #a9cddd;
  --text-color-slate-500: #a9cddd;
  --text-color-slate-600: #b8d6e4;
  --text-color-slate-700: #cfe6f0;
  --text-color-slate-800: #dff1f8;
  --text-color-slate-900: #eefaff;
  --text-color-brand-600: #8fe4ff;
  --text-color-brand-700: #8fe4ff;
  --text-color-brand-800: #b8eeff;
  --text-color-brand-900: #b8eeff;
  --text-color-red-700: #ffa39b;
  --text-color-amber-900: #ffe0a0;
  --border-color-slate-100: #1d4560;
  --border-color-slate-200: #24516c;
  --border-color-slate-300: #4f8dab;
  --border-color-slate-400: #4f8dab;
  --border-color-brand-100: #2a6786;
  --background-color-amber-50: #38290a;
  --background-color-red-50: #3a1517;
  --background-color-amber-100: #4d3a0c;
  --color-amber-200: #6a4f0e;
  --color-amber-300: #8a6a1c;
  --background-color-sky-50: #102f45;
  --color-sky-200: #2a6786;
  --color-sky-950: #dff1f8;
  /* The cards' drawings (guided/ink.ts). */
  --fig-ink: #e6f5fc;
  --fig-arrow: #6cc8ff;
  --fig-soft: #a9cddd;
  --fig-paper: #0b1a28;
  --fig-panel: #12293c;
  --fig-edge: #4f8dab;
  --fig-up: #ffb27a;
  --fig-down: #6fe3d6;
  --fig-good: #6fe9ab;
  --fig-count: #c9a8ff;
}
.lab-holo .text-white { color: #fff; }
.lab-holo .bg-brand-600, .lab-holo .bg-brand-700 { background-color: #0b6ea6; }
/* A new task's flash (objective-tracker.tsx), dark enough for light words. */
@keyframes holo-task-flash { from { background-color: #14618c; } to { background-color: transparent; } }
.lab-holo [class*="lab-task-flash"] { animation-name: holo-task-flash; }
.lab-holo .ring-brand-600 { --tw-ring-color: #4fd2ff; }
.lab-holo [class*="bg-slate-900"] { background-color: rgb(2 8 15 / 0.82); }
.lab-holo [class*="text-[#007a37]"], .lab-holo [class*="text-[#006b30]"] { color: #6fe9ab; }
.lab-holo .btn-main { background: #0b6ea6; border-color: #4fd2ff; color: #fff; }
.lab-holo .btn-main:hover { background: #0d82c4; }
.lab-holo .btn-plain { background: #0b1a28; border-color: #4f93b3; color: #dcf0f8; }
.lab-holo .btn-plain:hover { background: #153047; }
`;
