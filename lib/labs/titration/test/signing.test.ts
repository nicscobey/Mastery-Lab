import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { signingKey, signScore } from "../../signing";

const HEX = "ab".repeat(32);

test("signing key: id and hex secret from the environment value", () => {
  const key = signingKey(`3:${HEX}`);
  assert.equal(key?.id, 3);
  assert.equal(key?.secret.length, 32);
  assert.equal(signingKey(undefined), null);
  assert.equal(signingKey("3:abcd"), null, "at least 32 bytes");
  assert.equal(signingKey(HEX), null, "needs the id");
});

test("signature: HMAC-SHA256 over attempt id, version and score text, in hex", () => {
  const key = signingKey(`1:${HEX}`)!;
  const expected = createHmac("sha256", Buffer.from(HEX, "hex")).update('a1:1.0.0:{"total":90}').digest("hex");
  assert.equal(signScore(key, "a1", "1.0.0", '{"total":90}'), expected);
});
