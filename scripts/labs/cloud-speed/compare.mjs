// The old way and the new way of drawing, on the same frozen moments: how long
// each takes, and whether the picture is the same. Then what bigger ideas could save.
// node scripts/labs/cloud-speed/compare.mjs <out folder>
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const [out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const software = process.platform === "linux";
const args = software ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ channel: "chromium", args });
const FRAMES = software ? 3 : 25;
const all = {};

for (const lab of ["titration", "density"])
  for (const quality of ["medium", "high"]) {
    const name = `${lab}-${quality}`;
    if (process.env.ONLY && process.env.ONLY !== name) continue;
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: software ? 1 : 2 });
    const page = await context.newPage();
    page.on("pageerror", (e) => console.log(name, "page error:", e.message));
    try {
      await page.addInitScript(() => localStorage.setItem("lab.radio", "off"));
      await page.goto(`http://localhost:3000/lab-bench?lab=${lab}&mode=guided&dev=1&quality=${quality}`);
      await page.getByTestId("enter-lab").click({ timeout: 90_000 });
      await page.locator('[data-testid="lab-start"]:enabled').click({ timeout: 600_000 });
      await page.waitForTimeout(software ? 15_000 : 6000);
      const r = await page.evaluate(async (FRAMES) => {
        const s = window.__stage();
        const { gl, scene, camera } = s;
        const c = window.__composer;
        const ctx = gl.getContext();
        const info = ctx.getExtension("WEBGL_debug_renderer_info");
        const px = new Uint8Array(4);
        const wait = () => {
          const f = ctx.getParameter(ctx.FRAMEBUFFER_BINDING);
          ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
          ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
          ctx.bindFramebuffer(ctx.FRAMEBUFFER, f);
        };
        s.setFrameloop("never");
        await new Promise((r) => setTimeout(r, 300));
        // Frozen below: the same moment every time.
        const now = performance.now.bind(performance);
        const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
        const { width, height } = gl.domElement;
        const shot = () => {
          const a = new Uint8Array(width * height * 4);
          ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
          ctx.readPixels(0, 0, width, height, ctx.RGBA, ctx.UNSIGNED_BYTE, a);
          return a;
        };
        const compare = (a, b) => {
          let most = 0;
          let over2 = 0;
          let over8 = 0;
          for (let i = 0; i < a.length; i += 4) {
            const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
            if (d > most) most = d;
            if (d > 2) over2 += 1;
            if (d > 8) over8 += 1;
          }
          const n = a.length / 400;
          return { most, "% over 2": +(over2 / n).toFixed(3), "% over 8": +(over8 / n).toFixed(3) };
        };
        const meshes = [];
        scene.traverse((o) => o.isMesh && meshes.push(o));
        const mats = (o) => [o.material].flat();
        const solid = (o) => o.matrixAutoUpdate === false && o.renderOrder >= 1 && !mats(o).some((m) => m.transparent || m.transmission > 0);
        const oldOrder = () => {
          const was = meshes.filter(solid).map((o) => [o, o.renderOrder]);
          was.forEach(([o]) => (o.renderOrder = 1));
          return () => was.forEach(([o, r]) => (o.renderOrder = r));
        };
        const CHUNK = "#include <lights_physical_pars_fragment>";
        const oldLight = () => {
          const them = [...new Set(meshes.flatMap(mats))].filter((m) => /Standard|Physical/.test(m.type));
          const was = them.map((m) => [m, m.onBeforeCompile, m.customProgramCacheKey]);
          them.forEach((m) => {
            const f = m.onBeforeCompile;
            const key = m.customProgramCacheKey;
            m.onBeforeCompile = function (shader, r) {
              f.call(this, shader, r);
              if (shader.fragmentShader.includes(CHUNK)) shader.fragmentShader = shader.fragmentShader.replace(CHUNK, `${CHUNK}\n#undef RE_Direct_RectArea\n#define RE_Direct_RectArea RE_Direct_RectArea_Physical`);
            };
            m.customProgramCacheKey = function () {
              return `${key.call(this)}|old light`;
            };
            m.needsUpdate = true;
          });
          return () =>
            was.forEach(([m, f, k]) => {
              m.onBeforeCompile = f;
              m.customProgramCacheKey = k;
              m.needsUpdate = true;
            });
        };
        const views = {
          bench: null,
          flask: { pos: [-0.04, 0.22, 0.5], target: [0, 0.12, 0] },
          left: { pos: [-1.1, 0.75, 1.4], target: [0.5, 0.2, -0.4] },
          right: { pos: [1.3, 0.9, 1.2], target: [-0.6, 0.1, -0.4] },
          windows: { pos: [0, 0.62, 0.3], target: [0.3, 0.6, -2] },
        };
        const seen = {};
        for (const [view, cam] of Object.entries(views)) {
          window.__labCam = cam ?? undefined;
          performance.now = now;
          let u = s.clock.elapsedTime;
          if (cam) for (let i = 0; i < 14; i += 1) s.advance((u += 0.1));
          const fixed = now();
          performance.now = () => fixed;
          const at = s.clock.elapsedTime;
          const frame = () => {
            s.advance(at);
            wait();
          };
          for (let i = 0; i < 3; i += 1) frame();
          // Old and new by turns, so a busy computer slows both.
          const took = { old: [], now: [], order: [], light: [] };
          const shots = {};
          const turn = (label, on) => {
            const off = on.map((f) => f());
            frame();
            frame();
            for (let i = 0; i < (view === "bench" ? FRAMES : Math.max(2, FRAMES / 5)); i += 1) {
              const from = now();
              frame();
              took[label].push(now() - from);
            }
            shots[label] = shot();
            off.reverse().forEach((f) => f());
          };
          for (let round = 0; round < 2; round += 1) {
            turn("old", [oldOrder, oldLight]);
            turn("now", []);
            if (view === "bench") {
              turn("order", [oldLight]);
              turn("light", [oldOrder]);
            }
            await new Promise((r) => setTimeout(r, 0));
          }
          seen[view] = {
            old: +median(took.old).toFixed(1),
            now: +median(took.now).toFixed(1),
            ...(view === "bench" ? { "only the new order": +median(took.order).toFixed(1), "only the skipped light": +median(took.light).toFixed(1) } : {}),
            picture: compare(shots.old, shots.now),
          };
          const c2 = document.createElement("canvas");
          c2.width = width;
          c2.height = height;
          const ctx2 = c2.getContext("2d");
          for (const label of ["old", "now"]) {
            const im = ctx2.createImageData(width, height);
            for (let y = 0; y < height; y += 1) im.data.set(shots[label].subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
            ctx2.putImageData(im, 0, 0);
            seen[view][`${label}.png`] = c2.toDataURL("image/png");
          }
          if (view === "bench") {
            // Bigger ideas: only how long, not how they'd look.
            const bigger = {};
            const plain = shots.now;
            const idea = async (label, on) => {
              const off = on();
              const ms = [];
              frame();
              frame();
              for (let i = 0; i < FRAMES; i += 1) {
                const from = now();
                frame();
                ms.push(now() - from);
              }
              const same = compare(plain, shot());
              off();
              frame();
              bigger[label] = { ms: +median(ms).toFixed(1), ...same };
              await new Promise((r) => setTimeout(r, 0));
            };
            await idea("as it is", () => () => {});
            await idea("the still room kept (its solid things in one flat color)", () => {
              const Basic = meshes.flatMap(mats).find((m) => m.type === "MeshBasicMaterial").constructor;
              const flat = new Basic({ color: "#888" });
              const was = meshes.filter(solid).map((o) => [o, o.material]);
              was.forEach(([o]) => (o.material = flat));
              return () => was.forEach(([o, m]) => (o.material = m));
            });
            await idea("no window light at all", () => {
              const l = [];
              scene.traverse((o) => o.isRectAreaLight && l.push(o));
              l.forEach((o) => (o.visible = false));
              return () => l.forEach((o) => (o.visible = true));
            });
            await idea("Salty with half his triangles", () => {
              const g = [...new Set(meshes.filter((o) => o.layers.isEnabled(2) && o.geometry.index?.count > 15_000).map((o) => o.geometry))];
              const was = g.map((x) => ({ ...x.drawRange }));
              g.forEach((x) => x.setDrawRange(0, Math.floor(x.index.count / 6) * 3));
              return () => g.forEach((x, i) => x.setDrawRange(was[i].start, was[i].count));
            });
            const dof = c.passes.at(-1).effects?.find((e) => e.name === "DepthOfFieldEffect");
            if (dof)
              await idea("the blur behind, finished at half size", () => {
                const { width: w, height: h } = dof.renderTargetFar;
                dof.renderTargetFar.setSize(dof.renderTarget.width, dof.renderTarget.height);
                return () => dof.renderTargetFar.setSize(w, h);
              });
            const ao = c.passes.find((p) => p.configuration);
            if (ao) await idea("no see-through step in the corner shading", () => {
              const f = ao.renderTransparency;
              ao.renderTransparency = () => {};
              return () => (ao.renderTransparency = f);
            });
            const ratio = s.viewport.dpr;
            await idea("a quarter fewer dots each way", () => {
              s.setDpr(ratio * 0.75);
              return () => s.setDpr(ratio);
            }).catch(() => {});
            seen.bigger = bigger;
          }
        }
        return { gpu: info ? ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) : "?", size: [width, height], samples: c.inputBuffer.samples, seen };
      }, FRAMES);
      for (const [view, v] of Object.entries(r.seen))
        for (const label of ["old.png", "now.png"])
          if (v[label]) {
            writeFileSync(`${out}/${name}-${view}-${label}`, Buffer.from(v[label].split(",")[1], "base64"));
            delete v[label];
          }
      all[name] = r;
    } catch (e) {
      all[name] = { failed: String(e).slice(0, 900) };
    }
    console.log(name, JSON.stringify(all[name], null, 1));
    writeFileSync(`${out}/compare.json`, JSON.stringify(all, null, 1));
    await context.close();
  }
await browser.close();
