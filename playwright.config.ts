import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { localSupabase } from "./e2e/local-supabase.mjs";
import { webkitOnMacPattern } from "./e2e/lanes.mjs";

// Browser tests for the class pages. They run ONLY against a local app and the
// local Supabase: localSupabase() throws unless `supabase status` reports
// 127.0.0.1/localhost.
//
// `npm run test:e2e` runs e2e/run.mjs: one production build on port 3200,
// and the spec files in lanes side by side, each lane with its own seeded
// accounts (e2e/lanes.mjs). The runner sets E2E_BASE_URL, E2E_LANE,
// E2E_SEED_FILE and E2E_AUTH_DIR for each lane, and starts the server itself.
//
// `npx playwright test` on its own still works as before: one lane, on a dev
// server (port 3200, build folder .next-e2e), after `node e2e/seed.mjs`.
const supabase = localSupabase() as { apiUrl: string; publishableKey: string };
const PORT = 3200;
const ICAL_FIXTURES_DIR = path.join(__dirname, "e2e", ".ical");
const runnerURL = process.env.E2E_BASE_URL;
const baseURL = runnerURL ?? `http://127.0.0.1:${PORT}`;
const lane = process.env.E2E_LANE;
// e2e/run.mjs --cloud / --mac-only: the photo hand-in specs run in Chromium
// in the cloud and in WebKit on the Mac (e2e/lanes.mjs, WEBKIT_ON_MAC).
const split = process.env.E2E_SPLIT;

export default defineConfig({
  testDir: "./e2e",
  // The tests change the seeded data as they go, so within a lane they run in
  // order. Lanes run side by side, each on its own seed.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  ...(lane ? { outputDir: path.join(__dirname, "test-results", lane) } : {}),
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
      testIgnore: split === "mac" ? [/\.webkit\.spec\.ts/, webkitOnMacPattern] : /\.webkit\.spec\.ts/,
    },
    // Safari's own behavior where it differs: Playwright's WebKit build runs *.webkit.spec.ts
    // (WebKit only) and *.both.spec.ts (also run in Chromium).
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
      dependencies: ["setup"],
      testMatch: /\.(webkit|both)\.spec\.ts/,
      ...(split === "cloud" ? { testIgnore: webkitOnMacPattern } : {}),
    },
  ],
  webServer: runnerURL ? undefined : {
    command: `npx next dev --port ${PORT} --hostname 127.0.0.1`,
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      STEMWISE_DIST_DIR: ".next-e2e",
      NEXT_PUBLIC_SUPABASE_URL: supabase.apiUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabase.publishableKey,
      // School calendar feeds come from files the tests write here, never
      // from Google (lib/school-calendar-feed.ts; e2e/23-school-calendar.spec.ts).
      STEMWISE_ICAL_FIXTURES_DIR: ICAL_FIXTURES_DIR,
      // Test-only pages for shared components (app/(app)/dev/*), never in production.
      STEMWISE_DEV_PAGES: "1",
      // Unit videos: never ask YouTube or Vimeo about a link (lib/video-actions.ts).
      STEMWISE_VIDEO_LOOKUP: "off",
    },
  },
});
