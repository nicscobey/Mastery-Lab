// The labs' pictures before and after, on the same frozen moments, through the
// steps of each lab and with colored liquids. On a Mac, also how long a frame takes.
// node scripts/labs/cloud-speed/steps.mjs <out folder> [chromium|webkit]
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, webkit } from "@playwright/test";

const [out, engine = "chromium"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const software = process.platform === "linux";
const args = software ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"];
const browser = engine === "webkit" ? await webkit.launch() : await chromium.launch({ channel: "chromium", args });
const all = {};
const save = () => writeFileSync(`${out}/steps.json`, JSON.stringify(all, null, 1));

/** In the page: how it was drawn before, by turns with how it is now. */
const setUp = () => {
  const s = window.__stage();
  const { gl } = s;
  const ctx = gl.getContext();
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const { width, height } = gl.domElement;
  const shot = () => {
    const a = new Uint8Array(width * height * 4);
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
    ctx.readPixels(0, 0, width, height, ctx.RGBA, ctx.UNSIGNED_BYTE, a);
    gl.resetState();
    return a;
  };
  const png = (a) => {
    const el = document.createElement("canvas");
    Object.assign(el, { width, height });
    const x = el.getContext("2d");
    const im = x.createImageData(width, height);
    for (let y = 0; y < height; y += 1) im.data.set(a.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
    x.putImageData(im, 0, 0);
    return el.toDataURL("image/png");
  };
  const compare = (a, b) => {
    let most = 0;
    const over = { 0: 0, 2: 0, 4: 0, 8: 0 };
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
      if (d > most) most = d;
      for (const k in over) if (d > k) over[k] += 1;
    }
    return `most ${most}; ${Object.entries(over).map(([k, n]) => `${((n / a.length) * 400).toFixed(4)}% over ${k}`).join(", ")}`;
  };
  window.__bench = async (timed) => {
    const ao = window.__composer.passes.find((p) => p.configuration);
    let glass = null;
    const set = gl.setRenderTarget;
    gl.setRenderTarget = function (t, ...rest) {
      if (t?.texture?.generateMipmaps && t.samples >= 1 && !t.isWebGLCubeRenderTarget && t.texture.type === 1016) glass = t;
      return set.call(this, t, ...rest);
    };
    s.setFrameloop("never");
    await pause(200);
    const now = performance.now.bind(performance);
    const still = now();
    performance.now = () => still;
    const t = s.clock.elapsedTime;
    s.advance(t);
    gl.setRenderTarget = set;
    const cam = s.get().camera;
    // The picture behind the glass whole again, as after the view moves.
    const whole = () => {
      if (!glass) return;
      const { x } = cam.position;
      cam.position.x = x + 0.3;
      gl.setRenderTarget(glass);
      cam.position.x = x;
      cam.updateMatrixWorld(true);
      gl.setRenderTarget(null);
    };
    const samples = (n) => {
      if (!glass) return;
      glass.samples = n;
      glass.dispose();
    };
    const lean = ao.renderTransparency;
    const own = Object.getPrototypeOf(ao).renderTransparency;
    const ways = {
      before: () => (samples(4), (ao.renderTransparency = own)),
      "glass only": () => (samples(2), (ao.renderTransparency = own)),
      "see-through only": () => (samples(4), (ao.renderTransparency = lean)),
      after: () => (samples(2), (ao.renderTransparency = lean)),
    };
    const frames = (n) => {
      for (let i = 0; i < n; i += 1) s.advance(t);
    };
    const r = { glassFound: !!glass, leanInUse: lean !== own, pictures: {}, shots: {} };
    ways.before();
    whole();
    frames(3);
    const before = shot();
    whole();
    frames(3);
    r.pictures["before, twice"] = compare(before, shot());
    r.shots.before = png(before);
    for (const k of ["glass only", "see-through only", "after"]) {
      ways[k]();
      whole();
      frames(3);
      const a = shot();
      r.pictures[k] = compare(before, a);
      if (k === "after") r.shots.after = png(a);
    }
    const e = ctx.getError();
    if (e) r.error = e;
    if (timed) {
      const px = new Uint8Array(4);
      const one = () => {
        const from = now();
        s.advance(t);
        ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
        ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
        gl.resetState();
        return now() - from;
      };
      const took = Object.fromEntries(Object.keys(ways).map((k) => [k, []]));
      for (let round = 0; round < 6; round += 1)
        for (const k of Object.keys(ways)) {
          ways[k]();
          whole();
          frames(4);
          const a = [];
          for (let i = 0; i < 24; i += 1) a.push(one());
          took[k].push(a.sort((x, y) => x - y)[12]);
          await pause(20);
        }
      r.ms = Object.fromEntries(Object.entries(took).map(([k, a]) => [k, `${(a.reduce((x, y) => x + y) / a.length).toFixed(1)} (${a.map((x) => x.toFixed(1)).join(" ")})`]));
    }
    ways.after();
    performance.now = now;
    s.setFrameloop("always");
    return r;
  };
};

for (const lab of ["titration", "density"])
  for (const quality of ["medium", "high"]) {
    const name = `${lab}-${quality}`;
    if (process.env.ONLY && !process.env.ONLY.split(",").includes(name)) continue;
    all[name] = {};
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: software ? 1 : 2 });
    const page = await context.newPage();
    page.setDefaultTimeout(300_000);
    page.on("pageerror", (e) => console.log(name, "page error:", e.message));
    try {
      await page.addInitScript(() => localStorage.setItem("lab.radio", "off"));
      await page.goto(`http://localhost:3000/lab-bench?lab=${lab}&mode=guided&dev=1&quality=${quality}`);
      await page.getByTestId("enter-lab").click();
      await page.locator('[data-testid="lab-start"]:enabled').click({ timeout: 600_000 });
      await page.waitForTimeout(software ? 10_000 : 4000);
      await page.evaluate(setUp);
      const look = async (label) => {
        await page.waitForTimeout(software ? 15_000 : 5000);
        const r = await page.evaluate((timed) => window.__bench(timed), !software);
        for (const [k, v] of Object.entries(r.shots)) writeFileSync(`${out}/${name} ${label} - ${k}.png`, Buffer.from(v.split(",")[1], "base64"));
        delete r.shots;
        all[name][label] = r;
        console.log(name, label, JSON.stringify(r, null, 1));
        save();
      };
      const panel = async (work) => {
        // It's open when the lab starts.
        if ((await page.getByTestId("jump-select").count()) === 0) await page.getByTestId("toggle-panel").click();
        await page.getByTestId("jump-select").waitFor({ timeout: 60_000 });
        await work();
        await page.getByTestId("toggle-panel").click();
      };
      let names = [];
      await panel(async () => {
        names = await page.getByTestId("jump-select").locator("option").allTextContents();
      });
      console.log(name, names);
      const last = names.length - 1;
      const picks = [...new Set([2, Math.round(last * 0.35), Math.round(last * 0.55), Math.round(last * 0.75), last])];
      for (const i of picks) {
        await panel(async () => {
          await page.getByTestId("jump-select").selectOption(String(i));
          await page.getByTestId("jump-go").click();
        });
        await look(`step ${i + 1}`);
      }
      if (lab === "titration")
        for (const color of ["phenolphthalein", "bromothymol_blue", "methyl_orange"]) {
          await panel(async () => {
            await page.getByTestId("indicator-select").selectOption(color);
            await page.getByTestId("naoh-slider").fill("35");
          });
          await look(color);
        }
    } catch (e) {
      all[name].failed = String(e).slice(0, 900);
      console.log(name, all[name].failed);
      await page.screenshot({ path: `${out}/${name}-failed.png` }).catch(() => {});
      save();
    }
    await context.close();
  }
await browser.close();
