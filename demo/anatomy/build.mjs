// Builds the demo from the app's own lab parts, unchanged, into dist/.
// ESBUILD=/path/to/node_modules/esbuild node build.mjs
import { createRequire } from "node:module";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.join(here, "../.."), out = path.join(here, "dist");
const require = createRequire(import.meta.url);
const { build } = require(process.env.ESBUILD ?? "esbuild");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const shell = { name: "shell", setup(b) {
  b.onLoad({ filter: /app\/ui\/labs\/.*\.tsx?$/ }, ({ path: p }) => ({
    contents: readFileSync(p, "utf8").replaceAll('"/labs/', '"./labs/').replaceAll("`/labs/", "`./labs/").replace('new Worker(new URL("./build.worker.ts", import.meta.url))', 'new Worker("./build.worker.js")'),
    loader: p.endsWith("x") ? "tsx" : "ts",
  }));
} };
// What needs the app's server isn't here: its actions say "unavailable", and going to another page goes to the demo's start page.
const standIns = { name: "stand-ins", setup(b) {
  b.onResolve({ filter: /^next\/(navigation|link)$/ }, ({ path: p }) => ({ path: path.join(here, "src/stand-ins", p === "next/link" ? "link.tsx" : "navigation.ts") }));
  // Nobody signs in here.
  b.onLoad({ filter: /\/app\/ui\/sign-in-again\.tsx$/ }, () => ({ loader: "tsx", contents: "export const SignInAgain = () => null;" }));
  b.onLoad({ filter: /\/app\/ui\/use-who\.tsx?$/ }, () => ({ loader: "ts", contents: "export const useWho = () => null;" }));
  b.onLoad({ filter: /\/lib\/.*\.ts$/ }, ({ path: p }) => {
    const text = readFileSync(p, "utf8");
    if (!/^["']use server["']/.test(text)) return null;
    return { loader: "ts", contents: [...text.matchAll(/^export async function (\w+)/gm)].map(([, n]) => `export const ${n} = async () => ({ error: "unavailable" });`).join("\n") };
  });
} };
const common = { bundle: true, minify: true, format: "iife", target: "es2022", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, alias: { "@": repo }, plugins: [shell, standIns], logLevel: "warning" };
await build({ ...common, entryPoints: [path.join(here, "src/start.tsx")], outfile: out + "/lab.js" });
await build({ ...common, entryPoints: [repo + "/app/ui/labs/shell/salty/build.worker.ts"], outfile: out + "/build.worker.js" });
// The app's own styles, made by its own Tailwind.
const { compile } = require("@tailwindcss/node"), { Scanner } = require("@tailwindcss/oxide");
const app = repo + "/app";
const compiler = await compile(readFileSync(app + "/globals.css", "utf8").replace('@import "tailwindcss";', '@import "tailwindcss" source(none);'), { base: app, onDependency() {} });
const scanner = new Scanner({ sources: [{ base: app + "/ui/labs", pattern: "**/*.tsx", negated: false }, { base: app + "/ui", pattern: "form-styles.ts", negated: false }, { base: here + "/src", pattern: "**/*.tsx", negated: false }] });
writeFileSync(out + "/lab.css", compiler.build(scanner.scan()));
cpSync(here + "/src/index.html", out + "/index.html");
cpSync(repo + "/public/labs", out + "/labs", { recursive: true });
if (existsSync(here + "/models")) cpSync(here + "/models", out + "/models", { recursive: true });
