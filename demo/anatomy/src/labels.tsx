import { useEffect, useRef } from "react";

// Names beside the model, each with a line to its place. The drawing says
// where each place is on the screen (dissect.tsx), and this lays the names out
// on both sides so they never lie on each other. Not React state: it changes
// every frame.

export type Mark = { text: string; x: number; y: number; /** Turned away from the student. */ hidden: boolean; tone?: "origin" | "insertion"; onClick?: () => void };
export const marks = { now: [] as Mark[] };
const COLOR = { origin: "#ff8b80", insertion: "#8db8ff", plain: "#bfe9fa" };

export function Labels({ clear }: { /** What the names stay clear of. */ clear: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = box.current!, svg = host.querySelector("svg")!, words: HTMLElement[] = [], lines: SVGLineElement[] = [], dots: SVGCircleElement[] = [];
    let id = 0, right = 0, tick = 0;
    const draw = () => {
      id = requestAnimationFrame(draw);
      const w = host.clientWidth, h = host.clientHeight, small = w < 640, all = marks.now;
      if (tick++ % 20 === 0) { const c = document.querySelector(clear)?.getBoundingClientRect(); right = c && !small ? c.left - 10 : w - 6; }
      while (words.length < all.length) {
        const b = document.createElement("button"); b.type = "button"; b.dataset.label = "";
        b.className = "absolute top-0 left-0 whitespace-nowrap rounded-md bg-[#071420]/85 px-2 py-0.5 text-sm font-semibold max-sm:px-1.5 max-sm:text-xs";
        host.append(b); words.push(b);
        const l = document.createElementNS("http://www.w3.org/2000/svg", "line"), c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        l.setAttribute("stroke-width", "1.5"); c.setAttribute("r", "3"); svg.append(l, c); lines.push(l); dots.push(c);
      }
      const seen = all.map((m, i) => ({ m, i })).filter(({ m }) => !m.hidden), middle = seen.reduce((s, { m }) => s + m.x, 0) / (seen.length || 1);
      words.forEach((b, i) => { const on = !!all[i] && !all[i].hidden; b.style.display = on ? "" : "none"; lines[i].style.display = dots[i].style.display = on ? "" : "none"; });
      const wide = seen.map(({ m, i }) => { const b = words[i]; if (b.textContent !== m.text) b.textContent = m.text; const act = !!m.onClick; b.onclick = m.onClick ?? null; b.tabIndex = -1; b.style.pointerEvents = act ? "auto" : "none"; b.style.boxShadow = act ? "0 0 0 1.5px #ffc24a" : ""; return b.offsetWidth; });
      // The half further left goes left, the rest right.
      const order = seen.map((s, k) => ({ ...s, wide: wide[k] })).sort((a, b) => a.m.x - b.m.x), half = Math.ceil(order.length / 2), gap = small ? 22 : 30;
      const sides = order.length === 1 ? [[], order] : [order.slice(0, half), order.slice(half)];
      sides.forEach((list, side) => {
        list.sort((a, b) => a.m.y - b.m.y);
        let y = -1e9;
        const out = small ? 30 : 74, edge = side ? Math.max(middle, ...list.map((s) => s.m.x)) + out : Math.min(middle, ...list.map((s) => s.m.x)) - out;
        const tall = (list.length - 1) * gap, from = list.length ? Math.min(list[0].m.y, h - tall - 40) : 0;
        list.forEach(({ m, i, wide }, k) => {
          y = Math.max(y + gap, k ? m.y : from, small ? (side ? 84 : 142) : 72);
          const x = side ? Math.min(edge, right - wide) : Math.max(edge - wide, 6), tone = COLOR[m.tone ?? "plain"];
          words[i].style.transform = `translate(${x.toFixed(1)}px, ${(y - 13).toFixed(1)}px)`; words[i].style.color = tone;
          const l = lines[i]; l.setAttribute("x1", String(side ? x : x + wide)); l.setAttribute("y1", String(y)); l.setAttribute("x2", String(m.x)); l.setAttribute("y2", String(m.y)); l.setAttribute("stroke", tone);
          dots[i].setAttribute("cx", String(m.x)); dots[i].setAttribute("cy", String(m.y)); dots[i].setAttribute("fill", tone);
        });
      });
    };
    draw();
    return () => { cancelAnimationFrame(id); marks.now = []; for (const b of words) b.remove(); svg.replaceChildren(); };
  }, [clear]);
  return <div ref={box} aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden" data-testid="labels"><svg className="absolute inset-0 h-full w-full" /></div>;
}
