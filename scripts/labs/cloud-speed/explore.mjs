// Where a frame goes, thing by thing, and what each idea would save. Each idea
// is tried on the same frozen moment, and its picture compared with the lab's own.
// node scripts/labs/cloud-speed/explore.mjs <out folder>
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
        // Frozen: the same moment every time.
        const still = performance.now();
        const now = performance.now.bind(performance);
        performance.now = () => still;
        const t = s.clock.elapsedTime + 0.016;
        const frame = () => {
          s.advance(t);
          wait();
        };
        const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
        const time = async () => {
          for (let i = 0; i < 2; i += 1) frame();
          const took = [];
          for (let i = 0; i < FRAMES; i += 1) {
            const from = now();
            frame();
            took.push(now() - from);
          }
          await new Promise((r) => setTimeout(r, 0));
          return +median(took).toFixed(1);
        };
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
        const ideas = {};
        const base = await time();
        const plain = shot();
        const again = await time();
        ideas["as it is"] = { ms: base, again, ...compare(plain, shot()) };
        const idea = async (label, on) => {
          try {
            const off = on();
            const ms = await time();
            const same = compare(plain, shot());
            off();
            ideas[label] = { ms, ...same };
          } catch (e) {
            ideas[label] = String(e);
          }
        };

        // Every single thing drawn.
        const things = {};
        {
          const draw = gl.renderBufferDirect;
          gl.renderBufferDirect = function (cam, sc, geometry, material, object, group) {
            const target = gl.getRenderTarget();
            const pass = sc === null ? "?" : cam !== camera ? (cam.isOrthographicCamera ? "shadow/contact/step" : "portrait") : target === c.inputBuffer ? "lab" : target ? "glass or shading step" : "screen";
            wait();
            const from = now();
            draw.call(this, cam, sc, geometry, material, object, group);
            wait();
            const ms = now() - from;
            let p = object;
            let label = "";
            for (let i = 0; p && i < 6 && !label; i += 1, p = p.parent) label = p.name || "";
            const col = material.color ? `#${material.color.getHexString()}` : "";
            const n = geometry.index ? geometry.index.count : (geometry.attributes.position?.count ?? 3);
            const key = `${pass} | ${label || material.name || "-"} ${object.type} ${material.type} ${col} rough ${material.roughness ?? "-"} coat ${material.clearcoat ?? "-"} order ${object.renderOrder} ${object.isInstancedMesh ? `x${object.count}` : ""}`;
            const at = (things[key] ??= { ms: 0, draws: 0, triangles: 0 });
            at.ms += ms;
            at.draws += 1;
            at.triangles += Math.round((n / 3) * (object.isInstancedMesh ? object.count : 1));
          };
          frame();
          gl.renderBufferDirect = draw;
        }
        const list = Object.entries(things).sort((a, b) => b[1].ms - a[1].ms);
        const byPass = {};
        for (const [k, v] of list) {
          const p = k.split(" | ")[0];
          const b = (byPass[p] ??= { ms: 0, draws: 0, triangles: 0 });
          for (const f of ["ms", "draws", "triangles"]) b[f] += v[f];
        }
        const top = list.slice(0, 45).map(([k, v]) => `${v.ms.toFixed(1)} ms, ${v.draws} draws, ${v.triangles} tris: ${k}`);

        const meshes = [];
        scene.traverse((o) => o.isMesh && meshes.push(o));
        const mats = (o) => [o.material].flat();
        const set = (test, change) => {
          const undo = [];
          const seen = new Set();
          for (const o of meshes) for (const m of mats(o)) if (!seen.has(m) && test(o, m)) {
            seen.add(m);
            undo.push(change(m, o));
            m.needsUpdate = true;
          }
          return () => {
            undo.forEach((u) => u());
            seen.forEach((m) => (m.needsUpdate = true));
          };
        };
        const room = (o) => o.renderOrder === 1;
        // Solid things' depth first, so that each dot's light is worked out once.
        const depthFirst = () => {
          const render = gl.render;
          const Basic = meshes.flatMap(mats).find((m) => m.type === "MeshBasicMaterial").constructor;
          const depth = new Basic({ colorWrite: false });
          const depth2 = new Basic({ colorWrite: false, side: 2 });
          gl.render = function (what, cam) {
            if (what !== scene || cam !== camera || gl.getRenderTarget() !== c.inputBuffer) return render.call(this, what, cam);
            const lists = gl.renderLists.get(scene, 0);
            const sort = lists.sort;
            const bg = scene.background;
            scene.background = null;
            lists.sort = (...a) => {
              sort(...a);
              lists.transmissive.length = 0;
              lists.transparent.length = 0;
              for (let i = lists.opaque.length - 1; i >= 0; i -= 1) {
                const it = lists.opaque[i];
                const m = it.material;
                if (m.alphaTest > 0 || m.alphaToCoverage || !m.depthWrite || !/^Mesh(Standard|Physical|Basic)Material$/.test(m.type) || m.onBeforeCompile.toString().length > 40) lists.opaque.splice(i, 1);
                else it.material = m.side === 2 ? depth2 : depth;
              }
            };
            render.call(this, scene, cam);
            lists.sort = sort;
            scene.background = bg;
            const auto = gl.autoClear;
            gl.autoClear = false;
            render.call(this, scene, cam);
            gl.autoClear = auto;
          };
          return () => (gl.render = render);
        };
        await idea("depth first", depthFirst);
        await idea("room without the window's light", () => {
          const l = [];
          scene.traverse((o) => o.isRectAreaLight && l.push(o));
          l.forEach((o) => (o.visible = false));
          return () => l.forEach((o) => (o.visible = true));
        });
        await idea("room takes no shadows", () => {
          const them = meshes.filter((o) => room(o) && o.receiveShadow);
          them.forEach((o) => (o.receiveShadow = false));
          return () => them.forEach((o) => (o.receiveShadow = true));
        });
        await idea("room without its fine relief", () => set((o, m) => room(o) && m.normalMap, (m) => {
          const n = m.normalMap;
          m.normalMap = null;
          return () => (m.normalMap = n);
        }));
        await idea("room without clear coats", () => set((o, m) => room(o) && m.clearcoat > 0 && !(m.transmission > 0), (m) => {
          const n = m.clearcoat;
          m.clearcoat = 0;
          return () => (m.clearcoat = n);
        }));
        await idea("room in flat color", () => {
          const Basic = meshes.flatMap(mats).find((m) => m.type === "MeshBasicMaterial").constructor;
          const flat = new Basic({ color: "#888" });
          const was = meshes.filter((o) => room(o) && !mats(o).some((m) => m.transparent || m.transmission > 0)).map((o) => [o, o.material]);
          was.forEach(([o]) => (o.material = flat));
          return () => was.forEach(([o, m]) => (o.material = m));
        });
        await idea("glass picture without extra samples", () => {
          const made = gl.setRenderTarget;
          let it = null;
          gl.setRenderTarget = function (target, ...rest) {
            if (target?.texture?.generateMipmaps && target.samples >= 4) {
              it = target;
              target.dispose();
              target.samples = 0;
            }
            return made.call(this, target, ...rest);
          };
          return () => {
            gl.setRenderTarget = made;
            if (it) {
              it.dispose();
              it.samples = 4;
            }
          };
        });
        await idea("Salty not there", () => {
          const them = meshes.filter((o) => o.layers.isEnabled(2));
          const was = them.map((o) => o.layers.mask);
          them.forEach((o) => (o.layers.mask = 0));
          return () => them.forEach((o, i) => (o.layers.mask = was[i]));
        });
        const effect = c.passes.at(-1);
        await idea("no depth of field", () => {
          const dof = effect.effects.find((e) => e.name === "DepthOfFieldEffect");
          const u = dof.update;
          dof.update = () => {};
          return () => (dof.update = u);
        });
        const lastly = await time();
        ideas["as it is, at the end"] = { ms: lastly, ...compare(plain, shot()) };
        return { gpu: info ? ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) : "?", size: [width, height], samples: c.inputBuffer.samples, byPass, top, ideas };
      }, FRAMES);
      all[name] = r;
    } catch (e) {
      all[name] = { failed: String(e).slice(0, 900) };
    }
    console.log(name, JSON.stringify(all[name], null, 1));
    writeFileSync(`${out}/explore.json`, JSON.stringify(all, null, 1));
    await context.close();
  }
await browser.close();
