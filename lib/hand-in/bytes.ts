// Bytes to and from the database's bytea text ("\x" and hex), for phone
// pages (they travel through the database: see the H2 migration).

export function toByteaHex(bytes: Uint8Array): string {
  let out = "\\x";
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

export function fromByteaHex(text: string): Uint8Array {
  const hex = text.startsWith("\\x") ? text.slice(2) : text;
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) throw new Error("Not bytea hex.");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

/** "KX4 29P" as the student sees it; what they type is tidied the same way by the database. */
export const tidyCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
export const showCode = (code: string) => (code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);
