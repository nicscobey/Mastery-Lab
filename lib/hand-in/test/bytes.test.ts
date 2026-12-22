// Phone pages' bytes through the database's bytea text (lib/hand-in/bytes.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { fromByteaHex, showCode, tidyCode, toByteaHex } from "../bytes";

test("bytes go to bytea hex and back unchanged", () => {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x10, 0x7f, 0x80]);
  assert.equal(toByteaHex(bytes), "\\xffd8ff00107f80");
  assert.deepEqual(fromByteaHex(toByteaHex(bytes)), bytes);
  assert.deepEqual(fromByteaHex("\\x"), new Uint8Array());
  assert.throws(() => fromByteaHex("\\xabc"));
  assert.throws(() => fromByteaHex("\\xzz"));
});

test("short codes are tidied as typed and shown in two parts", () => {
  assert.equal(tidyCode("kx4-29p"), "KX429P");
  assert.equal(tidyCode(" KX4 29P extra"), "KX429P");
  assert.equal(showCode("KX429P"), "KX4 29P");
  assert.equal(showCode("KX"), "KX");
});
