import assert from "node:assert/strict";
import { test } from "node:test";
import { rememberAuto, rememberedAuto } from "@/app/ui/labs/shell/stage/quality";

// What Auto stepped down to is kept for a day (app/ui/labs/shell/stage/quality.ts).

const HOUR = 60 * 60 * 1000;
const kept = new Map<string, string>();
const localStorage = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
};
const withWindow = (w: unknown, run: () => void) => {
  Object.assign(globalThis, { window: w });
  try {
    run();
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
};

test("kept for a day, then tried again; choosing Auto again forgets it", () =>
  withWindow({ localStorage }, () => {
    assert.equal(rememberedAuto(), null);
    rememberAuto("low", 1000);
    assert.equal(rememberedAuto(1000 + 23 * HOUR), "low");
    assert.equal(rememberedAuto(1000 + 25 * HOUR), null);
    assert.equal(rememberedAuto(500), null, "a clock that was set back");
    rememberAuto(null);
    assert.equal(rememberedAuto(1000), null);
  }));

test("anything else in storage, or no storage, is as if nothing was kept", () => {
  withWindow({ localStorage }, () => {
    for (const odd of ["", "low", "high 1000", "low soon"]) {
      kept.set("lab.graphics.auto", odd);
      assert.equal(rememberedAuto(1000), null);
    }
  });
  const locked = {
    get localStorage() {
      throw new Error("not allowed");
    },
  };
  withWindow(locked, () => {
    rememberAuto("low");
    assert.equal(rememberedAuto(), null);
  });
});
