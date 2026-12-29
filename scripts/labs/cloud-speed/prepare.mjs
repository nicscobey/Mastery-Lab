// Only for a measuring computer's own throwaway copy: a page that opens a lab
// without signing in or a database, and hooks to reach what draws it. Never
// run this in a copy you keep, and never commit what it makes.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

if (!process.env.CI) throw new Error("This changes the app's files: only for a cloud computer's copy.");
mkdirSync("app/lab-bench", { recursive: true });
cpSync("scripts/labs/cloud-speed/page.tsx.txt", "app/lab-bench/page.tsx");
rmSync("proxy.ts");
const file = "app/ui/labs/shell/stage/lean-effects.tsx";
const text = readFileSync(file, "utf8");
const hooked = text
  .replace("  useFrame(() => {", "  const get = useThree((s) => s.get);\n  useFrame(() => {\n    Object.assign(window, { __stage: get, __composer: composer.current });")
  .replace("import { useFrame }", "import { useFrame, useThree }");
if (hooked === text) throw new Error("No place found for the hooks");
writeFileSync(file, hooked);
