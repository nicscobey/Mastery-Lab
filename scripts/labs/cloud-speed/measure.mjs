// Times a frame of the bright-room labs, and what each part of it costs.
// node scripts/labs/cloud-speed/measure.mjs <out folder> [chromium|webkit]
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, webkit } from "@playwright/test";

const [out, engine = "chromium"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const software = process.platform === "linux";
const args = software ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"];
const browser = engine === "webkit" ? await webkit.launch() : await chromium.launch({ channel: "chromium", args });
const FRAMES = software ? 3 : 25;
const results = {};

for (const lab of ["titration", "density"])
  for (const quality of ["high", "medium"]) {
    const name = `${lab}-${quality}`;
    if (process.env.ONLY && process.env.ONLY !== name) continue;
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: software ? 1 : 2 });
    const page = await context.newPage();
    page.on("pageerror", (e) => console.log(name, "page error:", e.message));
    try {
      await page.addInitScript(() => localStorage.setItem("lab.radio", "off"));
      const t0 = Date.now();
      await page.goto(`http://localhost:3000/lab-bench?lab=${lab}&mode=guided&dev=1&quality=${quality}`);
      await page.getByTestId("enter-lab").click({ timeout: 90_000 });
      await page.locator('[data-testid="lab-start"]:enabled').click({ timeout: 600_000 });
      const opened = Date.now() - t0;
      await page.waitForTimeout(software ? 15_000 : 6000);
      const fps = await page.evaluate(() => window.__labFps);
      const r = await page.evaluate(async (FRAMES) => {
        const s = window.__stage();
        const { gl, scene, camera } = s;
        const c = window.__composer;
        const ctx = gl.getContext();
        const info = ctx.getExtension("WEBGL_debug_renderer_info");
        const px = new Uint8Array(4);
        // Waits for the graphics to finish everything asked of them.
        const sync = () => {
          const t = gl.getRenderTarget();
          ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
          ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
          gl.resetState();
          gl.setRenderTarget(t);
        };
        const end = () => {
          ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
          ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
          gl.resetState();
        };
        s.setFrameloop("never");
        await new Promise((r) => setTimeout(r, 300));
        let t = s.clock.elapsedTime;
        const frame = () => {
          t += 0.016;
          s.advance(t);
          end();
        };
        const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
        const time = async () => {
          for (let i = 0; i < 3; i += 1) frame();
          const all = [];
          for (let i = 0; i < FRAMES; i += 1) {
            const from = performance.now();
            frame();
            all.push(performance.now() - from);
            if (i % 5 === 4) await new Promise((r) => setTimeout(r, 0));
          }
          return +median(all).toFixed(1);
        };

        const parts = {};
        const picture = gl.domElement.toDataURL("image/png");
        const whatIf = { asItIs: await time() };
        const [, ...effects] = c.passes;
        const passes = c.passes.map((p) => p.name);

        // Each step's own time (waiting for each to finish adds a little to all of them).
        {
          const undo = [];
          let inside = 0;
          const wrap = (o, label) => {
            const f = o.render;
            o.render = function (...a) {
              const what = label ?? (inside ? null : a[0] === scene ? (scene.overrideMaterial ? "contact shadow" : "scene, outside the effects") : "other drawing");
              if (!what) return f.apply(this, a);
              sync();
              const from = performance.now();
              inside += 1;
              try {
                return f.apply(this, a);
              } finally {
                inside -= 1;
                sync();
                (parts[what] ??= []).push(performance.now() - from);
              }
            };
            undo.push(() => (o.render = f));
          };
          c.passes.forEach((p, i) => wrap(p, `${i} ${p.name}`));
          wrap(gl);
          const n = Math.min(8, FRAMES);
          for (let i = 0; i < n; i += 1) frame();
          for (const k of Object.keys(parts)) parts[k] = +(parts[k].reduce((a, b) => a + b, 0) / n).toFixed(2);
          undo.reverse().forEach((u) => u());
        }

        const meshes = (test) => {
          const found = [];
          scene.traverse((o) => o.isMesh && o.visible && test(o, [o.material].flat()[0]) && found.push(o));
          return found;
        };
        const without = async (label, test) => {
          const them = meshes(test);
          // Kept out of view by layers: some are shown and hidden every frame.
          const masks = them.map((o) => o.layers.mask);
          them.forEach((o) => (o.layers.mask = 0));
          whatIf[`${label} (${them.length})`] = await time();
          them.forEach((o, i) => (o.layers.mask = masks[i]));
        };
        for (const p of effects) {
          if (p === c.passes.at(-1)) continue;
          p.enabled = false;
          whatIf[`no ${p.name}`] = await time();
          p.enabled = true;
        }
        const ao = effects.find((p) => p.configuration);
        if (ao) {
          const auto = ao.autoDetectTransparency;
          ao.autoDetectTransparency = false;
          const f = ao.renderTransparency;
          ao.renderTransparency = () => {};
          whatIf["no see-through step in the shading"] = await time();
          ao.renderTransparency = f;
          ao.autoDetectTransparency = auto;
        }
        await without("no glass", (o, m) => m.transmission > 0);
        await without("no see-through things", (o, m) => m.transparent);
        await without("no room", (o) => o.renderOrder === 1);
        {
          const sm = gl.shadowMap;
          let v = false;
          Object.defineProperty(sm, "needsUpdate", { configurable: true, get: () => v, set: () => {} });
          whatIf["shadows kept"] = await time();
          Object.defineProperty(sm, "needsUpdate", { configurable: true, writable: true, value: v });
          const f = gl.render;
          gl.render = function (what, cam) {
            if (what === scene && scene.overrideMaterial) return;
            return f.call(this, what, cam);
          };
          whatIf["contact shadow kept"] = await time();
          gl.render = f;
        }
        whatIf.asItIsAgain = await time();
        gl.info.autoReset = false;
        gl.info.reset();
        frame();
        const { calls, triangles } = gl.info.render;
        const lights = [];
        scene.traverse((o) => o.isLight && lights.push(o.type));
        return { gpu: info ? ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) : "?", size: [ctx.drawingBufferWidth, ctx.drawingBufferHeight], passes, parts, whatIf, calls, triangles, lights, picture };
      }, FRAMES);
      writeFileSync(`${out}/${name}.png`, Buffer.from(r.picture.split(",")[1], "base64"));
      delete r.picture;
      results[name] = { opened, fps, ...r };
    } catch (e) {
      results[name] = { failed: String(e).slice(0, 600) };
      await page.screenshot({ path: `${out}/${name}-failed.png` }).catch(() => {});
    }
    console.log(name, JSON.stringify(results[name], null, 1));
    writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 1));
    await context.close();
  }
await browser.close();
