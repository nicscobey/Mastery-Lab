// Chemistry in text: {2Al + 3Cl2 -> 2AlCl3} and {SO4^2-} turn into subscripts, charges and an arrow.
export const chem = (s) =>
  s
    .replace(/\^(\d?[+-])/g, (_, c) => `<sup>${c.replace("-", "−")}</sup>`)
    .replace(/([A-Za-z)])(\d+)/g, "$1<sub>$2</sub>")
    .replace(/_(\d+|[a-z])/g, "<sub>$1</sub>")
    .replace(/\((aq|s|l|g)\)/g, '<small class="st">($1)</small>')
    .replace(/->/g, '<span class="arr">→</span>');
export const T = (s) => String(s).replace(/\{([^{}]+)\}/g, (_, c) => `<span class="ch">${chem(c)}</span>`);
export const eq = (s) => `<p class="eqline">${T(`{${s}}`)}</p>`;
