// A short mark for a text, to tell whether two are the same without sending
// both (docs/review/live-site-fixes-2.md). Not for anything secret.

/** The same value written the same way, whatever order its fields came in. */
export function steadyJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(steadyJson).join(",")}]`;
  if (value && typeof value === "object") {
    const fields = Object.entries(value).filter(([, v]) => v !== undefined);
    return `{${fields.sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${steadyJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Two 32-bit hashes (FNV-1a) and the length. */
export function textMark(value: unknown): string {
  const text = typeof value === "string" ? value : steadyJson(value);
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return `${text.length}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}
