import type { NextConfig } from "next";
import { publicKeyProblem } from "./lib/supabase/public-key";

// Never build a site that publishes a secret key.
const keyProblem = publicKeyProblem(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
if (keyProblem) throw new Error(keyProblem);

const nextConfig: NextConfig = {
  /* config options here */
  // `npm run dev` serves "localhost" and blocks its dev-only scripts for other
  // hostnames. Local Supabase Auth uses 127.0.0.1 (site_url in
  // supabase/config.jsonc), so allow the app to be used there in development.
  // Has no effect on production builds.
  allowedDevOrigins: ["127.0.0.1"],
  // The browser tests (npm run test:e2e) run their own dev server next to
  // yours, which needs its own build folder: `next dev` allows one server per
  // folder. Unset everywhere else.
  ...(process.env.STEMWISE_DIST_DIR ? { distDir: process.env.STEMWISE_DIST_DIR } : {}),
  // The browser tests' own build (e2e/run.mjs, STEMWISE_E2E_BUILD=1) skips
  // the type check inside `next build`: the full checks run the type check
  // (npx tsc --noEmit) and the real build on their own, and this one would
  // also read stale types other build folders left behind. Every other build
  // checks types as usual.
  ...(process.env.STEMWISE_E2E_BUILD === "1" ? { typescript: { ignoreBuildErrors: true } } : {}),
  cacheComponents: true,
  // Always build from scratch. The saved build cache kept an old copy of
  // app/globals.css after the file changed (Dec 22, 2026), so the site was
  // built without its new styles. Vercel restores that cache between deploys.
  experimental: { turbopackFileSystemCacheForBuild: false },
  // The 3D titration lab's old address (before the Labs pages). The query
  // (?dev=1, ?preview=1) is passed on.
  async redirects() {
    return [{ source: "/labs/titration/prototype", destination: "/labs/titration/lab", permanent: false }];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
