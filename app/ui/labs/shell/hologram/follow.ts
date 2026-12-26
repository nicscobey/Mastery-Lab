import { grab } from "../stage/grab";

// Following one pointer from press to release, over the whole window, so a
// drag that leaves the table is still a drag. One at a time: a second press
// ends the first.

let stop: (() => void) | null = null;

/** Calls `move` as the pointer moves (`far`: px from where it was pressed), then `end` once; `done` is false if it was cut short. */
export function follow(e: PointerEvent, move: (e: PointerEvent, far: number) => void, end: (done: boolean) => void) {
  stop?.();
  grab.on = true;
  const { pointerId: id, clientX: x0, clientY: y0 } = e;
  const onMove = (m: PointerEvent) => m.pointerId === id && move(m, Math.hypot(m.clientX - x0, m.clientY - y0));
  const finish = (done: boolean) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("blur", onBlur);
    stop = null;
    grab.on = false;
    document.body.style.cursor = "";
    end(done);
  };
  const onUp = (u: PointerEvent) => u.pointerId === id && finish(true);
  const onCancel = (u: PointerEvent) => u.pointerId === id && finish(false);
  const onBlur = () => finish(false);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("blur", onBlur);
  stop = () => finish(false);
}

/** Ends a drag that's under way (the lab is closing). */
export const letGo = () => stop?.();
