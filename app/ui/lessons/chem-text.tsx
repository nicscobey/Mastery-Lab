import { Fragment, type ReactNode } from "react";

/** One formula or equation: "2Al2(SO4)3", "SO4^2-", "A + B -> C". */
function formula(text: string): ReactNode[] {
  // A number right after a letter or ")" is a subscript, one after "^" a charge, and any other is a coefficient.
  return text
    .replace(/->/g, "→")
    .split(/((?<=[A-Za-z)])\d+|\^\d?[+-])/)
    .map((part, k) => (k % 2 === 0 ? part : part.startsWith("^") ? <sup key={k}>{part.slice(1).replace("-", "−")}</sup> : <sub key={k}>{part}</sub>));
}

/** Text from a lesson's questions: what's in {braces} is drawn as chemistry. */
export function ChemText({ children }: { children: string }) {
  return (
    <>
      {children.split(/\{([^{}]+)\}/).map((part, k) => (
        <Fragment key={k}>{k % 2 ? <span className="whitespace-nowrap">{formula(part)}</span> : part}</Fragment>
      ))}
    </>
  );
}
