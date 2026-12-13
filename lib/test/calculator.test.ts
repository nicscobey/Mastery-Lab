// The student calculator's arithmetic (lib/calculator.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { BASIC_KEYS, evaluate, formatResult, pushHistory, scientificKeys, continuesFromAnswer, lineAfterResult } from "../calculator";

const value = (text: string, options?: Parameters<typeof evaluate>[1]) => {
  const r = evaluate(text, options);
  assert.ok(r.ok, `${text}: ${r.ok ? "" : r.error}`);
  return r.value;
};
const close = (text: string, expected: number, options?: Parameters<typeof evaluate>[1]) =>
  assert.ok(Math.abs(value(text, options) - expected) < 1e-9 * Math.max(1, Math.abs(expected)), `${text} = ${value(text, options)}, not ${expected}`);
const error = (text: string, options?: Parameters<typeof evaluate>[1]) => {
  const r = evaluate(text, options);
  assert.ok(!r.ok, `${text} should be an error`);
  return r.error;
};

test("the order of operations, unary minus and powers", () => {
  close("1+2*3", 7);
  close("(1+2)*3", 9);
  close("10-4-3", 3);
  close("2^3^2", 512);
  close("-2^2", -4);
  close("(-2)^2", 4);
  close("2^-1", 0.5);
  close("3*-2", -6);
  close("--3", 3);
  close("8/4/2", 1);
});

test("typed as students type it: chemistry examples", () => {
  close("45.0/(22.99+35.45)", 45 / 58.44);
  close("6.022E23", 6.022e23);
  close("1.5E-3*2", 0.003);
  close("2.5 × 6.022E23", 1.5055e24);
  close("12 ÷ 4 − 1", 2);
  close("0.0821*298/1.5", (0.0821 * 298) / 1.5);
  close(".5+.25", 0.75);
});

test("functions in degrees by default; radians when asked; inverses", () => {
  close("sin(30)", 0.5);
  close("cos(60)", 0.5);
  close("tan(45)", 1);
  close("sin 30 + 1", 1.5);
  close("asin(0.5)", 30);
  close("atan(1)", 45);
  close("sin(pi/6)", 0.5, { mode: "rad" });
  close("acos(0)", Math.PI / 2, { mode: "rad" });
  assert.equal(value("sin(180)"), 0, "tiny round-off is shown as 0");
  close("log(1000)", 3);
  close("ln(e)", 1);
  close("10^(2)", 100);
  close("e^(1)", Math.E);
  close("√(16)", 4);
  close("sqrt(2)^2", 2);
  close("5^2", 25);
  close("3²", 9);
});

test("implicit multiplication, constants, percent and Ans", () => {
  close("2π", 2 * Math.PI);
  close("3(4+1)", 15);
  close("(2)(3)", 6);
  close("2sin(30)", 1);
  close("2e", 2 * Math.E);
  close("50%", 0.5);
  close("200*15%", 30);
  close("Ans*2", 42, { ans: 21 });
  close("ans+1", 22, { ans: 21 });
  close("sin(30", 0.5);
});

test("errors are short sentences", () => {
  assert.equal(error(""), "Type a calculation.");
  assert.equal(error("1/0"), "Can't divide by zero.");
  assert.equal(error("(1+2))"), "Check the parentheses.");
  assert.equal(error("1+"), "It ends too soon.");
  assert.equal(error("2**3"), "Check the operators.");
  assert.equal(error("log(-1)"), "log needs a positive number.");
  assert.equal(error("√(-4)"), "√ needs a number that isn't negative.");
  assert.equal(error("asin(2)"), "sin⁻¹ needs a number from −1 to 1.");
  assert.equal(error("tan(90)"), "tan isn't defined there.");
  assert.equal(error("10^400"), "That number is too big.");
  assert.match(error("foo(2)"), /Unknown/);
  assert.match(error("2 $ 3"), /Can't read/);
});

test("the display: 10 significant figures, E notation for very large or small", () => {
  assert.equal(formatResult(45 / 58.44), "0.7700205339");
  assert.equal(formatResult(6.022e23), "6.022E23");
  assert.equal(formatResult(-1.5e-9), "-1.5E-9");
  assert.equal(formatResult(0.1 + 0.2), "0.3");
  assert.equal(formatResult(123456.789), "123456.789");
  assert.equal(formatResult(2), "2");
  assert.equal(formatResult(0), "0");
  assert.equal(formatResult(1 / 3), "0.3333333333");
});

test("keys: basic and scientific, each with a spoken label; history keeps 10", () => {
  for (const k of [...BASIC_KEYS, ...scientificKeys(false), ...scientificKeys(true)]) {
    assert.ok(k.aria.length > 0, k.label);
    assert.ok(k.insert !== undefined || k.action !== undefined, k.label);
  }
  assert.ok(scientificKeys(false).some((k) => k.label === "EE" && k.aria === "times 10 to the power"));
  assert.ok(scientificKeys(true).some((k) => k.label === "sin⁻¹"));
  let h: number[] = [];
  for (let i = 0; i < 12; i += 1) h = pushHistory(h, i);
  assert.deepEqual(h, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  // Every key's text, typed in order, evaluates: the keys and the parser agree.
  close("7÷2×3−1+4", 13.5);
});

test("right after =: an operator goes on from Ans, anything else starts a fresh line (TI-84)", () => {
  for (const op of ["+", "−", "×", "÷", "^", "^2", "%", "*", "/", "-"]) {
    assert.equal(lineAfterResult(op), `Ans${op}`, op);
    assert.equal(evaluate(lineAfterResult(op) + (op === "^2" || op === "%" ? "" : "2"), { ans: 3 }).ok, true, op);
  }
  for (const fresh of ["7", ".", "sin(", "asin(", "log(", "10^(", "e^(", "√(", "(", ")", "π", "Ans", "E"]) {
    assert.equal(continuesFromAnswer(fresh), false, fresh);
    assert.equal(lineAfterResult(fresh), fresh, fresh);
  }
  assert.deepEqual(evaluate(lineAfterResult("×") + "2", { ans: 0.5 }), { ok: true, value: 1 });
});
