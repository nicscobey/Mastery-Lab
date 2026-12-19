import assert from "node:assert/strict";
import test from "node:test";
import { isLocalTestBuild, testFeaturesAllowed } from "../test-build";

const local = { NODE_ENV: "production", STEMWISE_E2E_BUILD: "1", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" };

test("the browser tests' own build on this machine: test features on", () => {
  assert.equal(isLocalTestBuild(local), true);
  assert.equal(testFeaturesAllowed(local), true);
  assert.equal(isLocalTestBuild({ ...local, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" }), true);
  assert.equal(isLocalTestBuild({ ...local, NEXT_PUBLIC_SUPABASE_URL: "http://[::1]:54321" }), true);
});

test("production with the hosted Supabase: off, even with the flag set by mistake", () => {
  const hosted = { ...local, NEXT_PUBLIC_SUPABASE_URL: "https://abcdefgh.supabase.co" };
  assert.equal(isLocalTestBuild(hosted), false);
  assert.equal(testFeaturesAllowed(hosted), false);
  // A look-alike host is not this machine.
  assert.equal(isLocalTestBuild({ ...local, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1.example.com" }), false);
});

test("on Vercel: off, even with a local address", () => {
  assert.equal(isLocalTestBuild({ ...local, VERCEL: "1" }), false);
  assert.equal(testFeaturesAllowed({ ...local, VERCEL: "1" }), false);
});

test("without the flag, or with a missing or broken address: off in production", () => {
  assert.equal(testFeaturesAllowed({ ...local, STEMWISE_E2E_BUILD: undefined }), false);
  assert.equal(testFeaturesAllowed({ ...local, STEMWISE_E2E_BUILD: "true" }), false);
  assert.equal(testFeaturesAllowed({ ...local, NEXT_PUBLIC_SUPABASE_URL: undefined }), false);
  assert.equal(testFeaturesAllowed({ ...local, NEXT_PUBLIC_SUPABASE_URL: "not a url" }), false);
});

test("development: on, as before", () => {
  assert.equal(testFeaturesAllowed({ NODE_ENV: "development" }), true);
});
