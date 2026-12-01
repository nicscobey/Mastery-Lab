// Test-only: lets Node's built-in test runner load this folder's TypeScript.
// Node strips the types itself; this hook adds the ".ts" that the app's
// extensionless imports (needed by Next.js) leave out. Used via
//   node --import ./lib/labs/titration/test/register.mjs --test ...
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const relative = specifier.startsWith("./") || specifier.startsWith("../");
      if (relative && !/\.[cm]?[jt]sx?$/.test(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      throw error;
    }
  },
});
