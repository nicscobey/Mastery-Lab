// Test-only: lets Node's built-in test runner load this folder's TypeScript.
// Node strips the types itself; this hook adds the ".ts" that the app's
// extensionless imports (needed by Next.js) leave out, and resolves the
// app's "@/" path alias (tsconfig.json: "@/*" is the repo root). Used via
//   node --import ./lib/labs/titration/test/register.mjs --test ...
import { registerHooks } from "node:module";

const root = new URL("../../../../", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) specifier = new URL(specifier.slice(2), root).href;
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const local = specifier.startsWith("./") || specifier.startsWith("../") || specifier.startsWith("file:");
      if (local && !/\.[cm]?[jt]sx?$/.test(specifier)) {
        try {
          return nextResolve(`${specifier}.ts`, context);
        } catch {
          // The lessons' screens are plain JavaScript (lib/lessons/play).
          return nextResolve(`${specifier}.js`, context);
        }
      }
      throw error;
    }
  },
});
