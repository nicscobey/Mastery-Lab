import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { localSupabase } from "./e2e/local-supabase.mjs";

// Browser tests for the class pages (npm run test:e2e). They run ONLY against
// a local app and the local Supabase: localSupabase() throws unless
// `supabase status` reports 127.0.0.1/localhost. The app runs on its own dev
// server (port 3200, build folder .next-e2e) so it can sit next to yours.
const supabase = localSupabase() as { apiUrl: string; publishableKey: string };
const PORT = 3200;
const ICAL_FIXTURES_DIR = path.join(__dirname, "e2e", ".ical");
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  // The tests change the seeded data as they go, so they run in order.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, dependencies: ["setup"], testIgnore: /\.webkit\.spec\.ts/ },
    // Safari's own behavior where it differs: Playwright's WebKit build runs *.webkit.spec.ts
    // (WebKit only) and *.both.spec.ts (also run in Chromium).
    { name: "webkit", use: { ...devices["Desktop Safari"] }, dependencies: ["setup"], testMatch: /\.(webkit|both)\.spec\.ts/ },
  ],
  webServer: {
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
