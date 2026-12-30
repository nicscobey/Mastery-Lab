# Esc in a box, on a slow Mac (part of `claude/shared-browser-start-2`)

No database update. Live since Dec 30, 2026 (`07e1f1ff`).

In a locked quiz, Esc in one of our own boxes (the calculator, a reference sheet, Submit) also closes full screen in
Safari. That isn't leaving. When the box had already closed by then, the page forgave it for 1 second; full screen
closing more slowly than that would have counted as leaving. It forgives it for 3 seconds now.

Only full screen closing is forgiven. Another tab right after Esc still locks at once, and another window still starts
the 5-second count.

## Checked (Dec 30)

- A new test in `83-leaving-a-test` (18b): full screen closing 2 seconds after Esc isn't leaving, another window right after
  Esc is, and another tab locks. It passes in Chromium and fails with 1 second. The whole file passes, 31 of 31 with sign-ins.
- Not run: Safari's engine and real Safari, where full screen closes by itself on Esc.
