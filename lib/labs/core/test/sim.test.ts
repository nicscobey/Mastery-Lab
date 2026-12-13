import assert from "node:assert/strict";
import { test } from "node:test";
import { container, lengthPerML, levelFor, meniscusAt, radiusAt, volumeBelow } from "../sim/liquid";
import { diluted, gradientColor, mixed, toCss } from "../sim/mix";
import { judgeReading, shown, type Instrument } from "../sim/instrument";

const close = (a: number, b: number, eps: number) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("liquid: a cylinder's level is volume over area, and volumeBelow inverts it", () => {
  // 100 mL cylinder: radius 1.5 cm, floor at 2 mm, rim at 20 cm.
  const wall = [[0, 0.002], [0.015, 0.002], [0.015, 0.2]] as const;
  const c = container(wall, 0.2);
  const area = Math.PI * 0.015 ** 2;
  for (const mL of [1, 25, 100]) {
    const y = levelFor(c, mL);
    close(y, 0.002 + (mL * 1e-6) / area, 2e-5);
    close(volumeBelow(c, y), mL, 0.05);
  }
  assert.equal(levelFor(c, 0), 0.002);
  assert.equal(levelFor(c, -5), 0.002, "no liquid sits on the floor");
  assert.equal(levelFor(c, 1e6), 0.2, "overfull stops at the rim");
  assert.equal(volumeBelow(c, 0), 0);
});

test("liquid: radiusAt follows the wall and holds the top radius above it", () => {
  const wall = [[0, 0], [0.04, 0], [0.02, 0.1]] as const;
  assert.equal(radiusAt(wall, -1), 0);
  close(radiusAt(wall, 0.05), 0.03, 1e-12);
  assert.equal(radiusAt(wall, 0.5), 0.02);
});

test("liquid: a graduated tube's meniscus moves the right way and clamps", () => {
  const perML = lengthPerML(0.0055);
  close(perML, 0.010523, 1e-6);
  const burette = { zeroY: 1, perML, direction: "down" as const, min: -3, max: 50 };
  assert.ok(meniscusAt(burette, 10) < meniscusAt(burette, 0));
  assert.equal(meniscusAt(burette, 70), meniscusAt(burette, 50));
  const cylinder = { ...burette, direction: "up" as const, min: 0, max: 100 };
  assert.ok(meniscusAt(cylinder, 10) > meniscusAt(cylinder, 0));
});

test("mix: dilution and mixing conserve moles", () => {
  close(diluted(0.1, 25, 50), 0.05, 1e-15);
  assert.throws(() => diluted(0.1, 25, 0), RangeError);
  const m = mixed([{ volumeML: 50, concentrationM: 0.2 }, { volumeML: 50, concentrationM: 0 }]);
  assert.equal(m.volumeML, 100);
  close(m.concentrationM, 0.1, 1e-15);
  assert.deepEqual(mixed([]), { volumeML: 0, concentrationM: 0 });
});

test("mix: a gradient holds its ends and blends between stops", () => {
  const stops = [{ r: 0, g: 0, b: 0, a: 0 }, { r: 200, g: 100, b: 50, a: 1 }, { r: 0, g: 0, b: 0, a: 1 }];
  assert.deepEqual(gradientColor(stops, 4, 6, 1), stops[0]);
  assert.deepEqual(gradientColor(stops, 4, 6, 9), stops[2]);
  assert.deepEqual(gradientColor(stops, 4, 6, 5), stops[1]);
  assert.deepEqual(gradientColor(stops, 4, 6, 4.5), { r: 100, g: 50, b: 25, a: 0.5 });
  assert.equal(toCss(stops[1]), "rgba(200, 100, 50, 1)");
});

test("instrument: readings show to the resolution, and a typed reading counts within the tolerance", () => {
  const burette: Instrument = { resolution: 0.05, tolerance: 0.05, min: 0, max: 50 };
  assert.equal(shown(burette, 12.37), 12.35);
  assert.equal(shown(burette, 12.38), 12.4);
  assert.deepEqual(judgeReading(burette, 12.4, 12.35), { accepted: true }, "one drop off still counts");
  assert.deepEqual(judgeReading(burette, 12.45, 12.35), { accepted: false, reason: "misread" });
  assert.deepEqual(judgeReading(burette, 0, -0.1), { accepted: false, reason: "off_scale" });
  assert.deepEqual(judgeReading(burette, 50, 50), { accepted: true });
});
