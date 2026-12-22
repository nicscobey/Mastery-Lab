// The guard against publishing a secret Supabase key (lib/supabase/public-key.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { publicKeyProblem } from "../supabase/public-key";

const jwt = (role: string) => `${btoa('{"alg":"HS256"}')}.${btoa(JSON.stringify({ iss: "supabase", role }))}.sig`;

test("a secret key, new or old style, is refused, and never repeated in the message", () => {
  for (const key of ["sb_secret_" + "x".repeat(20), "  sb_secret_abc", jwt("service_role")]) {
    const problem = publicKeyProblem(key);
    assert.match(problem ?? "", /SECRET/);
    assert.ok(!problem!.includes(key.trim()));
  }
});

test("a publishable key, an old anon key and a missing one pass", () => {
  for (const key of ["sb_publishable_" + "x".repeat(20), jwt("anon"), "a.b.c", "", undefined]) assert.equal(publicKeyProblem(key), null);
});
