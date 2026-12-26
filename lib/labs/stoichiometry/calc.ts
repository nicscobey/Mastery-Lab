// The card's calculator: + − × ÷ and brackets, worked out in the usual order.

/** The value of what's typed, or null if it can't be worked out. */
export function calculate(typed: string): number | null {
  const text = typed.replace(/\s/g, "").replace(/,/g, ".").replace(/×|x|·/gi, "*").replace(/÷/g, "/").replace(/−/g, "-");
  const parts = text.match(/\d+\.?\d*|\.\d+|[-+*/()]/g);
  if (!parts || parts.join("") !== text) return null;
  let i = 0;
  const value = (): number => {
    const t = parts[i++];
    if (t === "-") return -value();
    if (t === "(") {
      const n = sum();
      return parts[i++] === ")" ? n : NaN;
    }
    return t === undefined ? NaN : Number(t);
  };
  const product = (): number => {
    let n = value();
    while (parts[i] === "*" || parts[i] === "/") n = parts[i++] === "*" ? n * value() : n / value();
    return n;
  };
  const sum = (): number => {
    let n = product();
    while (parts[i] === "+" || parts[i] === "-") n = parts[i++] === "+" ? n + product() : n - product();
    return n;
  };
  const n = sum();
  return i === parts.length && Number.isFinite(n) ? n : null;
}

/** What the calculator shows: up to 8 figures, never rounded for the student. */
export const calcText = (n: number) => String(Number(n.toPrecision(8)));
