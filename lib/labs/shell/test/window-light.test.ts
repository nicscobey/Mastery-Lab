import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { skipUnlitByWindow, withSkip } from "@/app/ui/labs/shell/room/window-light";

// The window's light is skipped where it can't reach
// (app/ui/labs/shell/room/window-light.ts), by adding to three.js's own
// shader. A newer three.js may have changed it: then nothing is skipped, the
// labs are slower, and this says so.

test("three.js's shader still has the place the check goes in", () => {
  const before = THREE.ShaderChunk.lights_physical_pars_fragment;
  const after = withSkip(before);
  assert.notEqual(after, before);
  assert.equal(after.match(/#define RE_Direct_RectArea\b/g)?.length, 2);
  assert.ok(after.indexOf("RE_Direct_RectArea_Physical( rectAreaLight,") > after.indexOf("void RE_Direct_RectArea_Physical("));
});

test("it's added once, however often the room is made", () => {
  const was = THREE.ShaderChunk.lights_physical_pars_fragment;
  skipUnlitByWindow();
  const once = THREE.ShaderChunk.lights_physical_pars_fragment;
  skipUnlitByWindow();
  assert.equal(THREE.ShaderChunk.lights_physical_pars_fragment, once);
  assert.notEqual(once, was);
});

test("another shader is left as it is", () => {
  assert.equal(withSkip("void main() {}"), "void main() {}");
});
