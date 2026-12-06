import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // `npm run dev` serves "localhost" and blocks its dev-only scripts for other
  // hostnames. Local Supabase Auth uses 127.0.0.1 (site_url in
  // supabase/config.jsonc), so allow the app to be used there in development.
  // Has no effect on production builds.
  allowedDevOrigins: ["127.0.0.1"],
  cacheComponents: true,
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
