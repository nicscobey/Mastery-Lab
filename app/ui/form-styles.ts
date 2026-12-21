// Shared Tailwind classes for form controls.
export const inputClass =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 focus:border-brand-500 focus:outline-2 focus:outline-brand-500/30";

// Buttons (docs/ui-polish-dec21.md §1): primary and secondary are the same
// height (38 px, the border included), so a row of them lines up. Small
// buttons are for rows and toolbars, all 30 px.
const buttonBase =
  "inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-4 py-2 text-sm leading-5 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

export const primaryButtonClass = `${buttonBase} border-brand-600 bg-brand-600 font-semibold text-white shadow-sm hover:border-brand-700 hover:bg-brand-700 focus-visible:outline-brand-600`;

export const secondaryButtonClass = `${buttonBase} border-slate-400 bg-white font-medium text-slate-800 shadow-xs hover:border-slate-500 hover:bg-slate-50 focus-visible:outline-brand-600`;

export const dangerButtonClass = `${buttonBase} border-red-700 bg-red-700 font-semibold text-white shadow-sm hover:bg-red-800 focus-visible:outline-red-700`;

const smallBase =
  "inline-flex min-h-[30px] items-center justify-center gap-1 rounded-md border px-2.5 py-1 text-xs leading-5 font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-60";

export const smallPrimaryButtonClass = `${smallBase} border-brand-600 bg-brand-600 font-semibold text-white hover:bg-brand-700`;

export const smallSecondaryButtonClass = `${smallBase} border-slate-400 bg-white text-slate-800 hover:bg-slate-50`;
