import { createHmac } from "node:crypto";

// Signs a lab score so the database knows the app's server worked it out
// (docs/lab-attempts-design.md §5.2). Server only: the key never reaches the
// browser. The same key is a row in private.lab_signing_keys, set through the
// SQL editor; LAB_SCORE_SIGNING_KEY holds "<key id>:<the secret in hex>".

export type SigningKey = { id: number; secret: Buffer };

/** The key from the environment, or null if it isn't set or isn't valid (then scores wait, "scoring"). */
export function signingKey(value = process.env.LAB_SCORE_SIGNING_KEY): SigningKey | null {
  const match = /^(\d{1,9}):([0-9a-fA-F]{64,})$/.exec(value?.trim() ?? "");
  if (!match || match[2].length % 2 !== 0) return null;
  return { id: Number(match[1]), secret: Buffer.from(match[2], "hex") };
}

/** hex(HMAC-SHA256(attemptId ":" version ":" scoreText)), as record_lab_score checks it. */
export function signScore(key: SigningKey, attemptId: string, scoringVersion: string, scoreText: string): string {
  return createHmac("sha256", key.secret).update(`${attemptId}:${scoringVersion}:${scoreText}`, "utf8").digest("hex");
}
