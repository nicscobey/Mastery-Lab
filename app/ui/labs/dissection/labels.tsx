import { useEffect, useRef } from "react";

// Names beside the model, each with a line to its place. The drawing says
// where each place is on the screen (dissect.tsx), and this lays the names out
// on both sides so they never lie on each other. Not React state: it changes
// every frame.

export type Mark = { text: string; x: number; y: number; /** Turned away from the student. */ hidden: boolean; tone?: "origin" | "insertion" | "over"; /** Not what's being worked on now. */ quiet?: boolean; /** Right over its place, not in the columns: what's pointed at. */ over?: boolean; onClick?: () => void };
/** `pull`: where the gold handle is on the screen, and which way it comes (one long). */
/** `keep`: from where to where across the screen the names stay clear of. */
export const marks = { now: [] as Mark[], keep: null as [number, number] | null, pull: null as { x: number; y: number; dx: number; dy: number } | null };
const COLOR = { origin: "#ff8b80", insertion: "#8db8ff", plain: "#bfe9fa", over: "#ffe2a6" };

export function Labels({ clear }: { /** What the names stay clear of. */ clear: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = box.current!, svg = host.querySelector("g")!, arrow = host.querySelector<SVGGElement>("[data-pull]")!, words: HTMLElement[] = [], lines: SVGLineElement[] = [], dots: SVGCircleElement[] = [];
    let id = 0, right = 0, tick = 0, taken: DOMRect[] = [];
    const draw = () => {
      id = requestAnimationFrame(draw);
      const w = host.clientWidth, h = host.clientHeight, small = w < 640, all = marks.now, pull = marks.pull;
      arrow.style.display = pull ? "" : "none";
      if (pull) { arrow.setAttribute("transform", `translate(${pull.x.toFixed(1)} ${pull.y.toFixed(1)}) rotate(${((Math.atan2(pull.dy, pull.dx) * 180) / Math.PI).toFixed(1)}) scale(${small ? 0.68 : 1})`); arrow.dataset.pull = [pull.x, pull.y, pull.dx, pull.dy].map((n) => n.toFixed(2)).join(); }
      if (tick++ % 20 === 0) { const c = document.querySelector(clear)?.getBoundingClientRect(); right = c && !small ? c.left - 10 : w - 6; taken = ["salty-bubble", "view-buttons"].flatMap((id) => document.querySelector(`[data-testid=${id}]`)?.getBoundingClientRect() ?? []); }
      while (words.length < all.length) {
        const b = document.createElement("button"); b.type = "button"; b.dataset.label = "";
        b.className = "absolute top-0 left-0 whitespace-nowrap rounded-md bg-[#071760]/85 px-2 py-0.5 text-sm font-semibold max-sm:px-1.5 max-sm:text-xs";
        host.append(b); words.push(b);
        const l = document.createElementNS("http://www.w3.org/2000/svg", "line"), c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        l.setAttribute("stroke-width", "1.5"); c.setAttribute("r", "3"); svg.append(l, c); lines.push(l); dots.push(c);
      }
      const seen = all.map((m, i) => ({ m, i })).filter(({ m }) => !m.hidden && !m.over), middle = seen.reduce((s, { m }) => s + m.x, 0) / (seen.length || 1);
      words.forEach((b, i) => { const on = !!all[i] && !all[i].hidden; b.style.display = on ? "" : "none"; lines[i].style.display = dots[i].style.display = on ? "" : "none"; });
      const wide = seen.map(({ m, i }) => { const b = words[i]; if (b.textContent !== m.text) b.textContent = m.text; const act = !!m.onClick; b.onclick = m.onClick ?? null; b.tabIndex = -1; b.style.pointerEvents = act ? "auto" : "none"; b.style.boxShadow = act ? "0 0 0 1.5px #ffc24a" : ""; b.style.opacity = lines[i].style.opacity = dots[i].style.opacity = m.quiet ? "0.6" : ""; b.style.zIndex = ""; return b.offsetWidth; });
      // The half further left goes left, the rest right. Round a bone, each goes to the side its place is on, as long as neither side gets crowded.
      const order = seen.map((s, k) => ({ ...s, wide: wide[k] })).sort((a, b) => a.m.x - b.m.x), even = Math.ceil(order.length / 2), round = marks.keep, half = round && !small ? Math.min(Math.max(order.filter((s) => s.m.x < (round[0] + round[1]) / 2).length, even - 2), even + 2) : even, gap = small ? 22 : 30;
      const sides = order.length === 1 && !(round && !small) ? [[], order] : [order.slice(0, half), order.slice(half)];
      sides.forEach((list, side) => {
        list.sort((a, b) => a.m.y - b.m.y);
        let y = -1e9;
        const keep = marks.keep, out = keep ? (small ? 12 : 36) : small ? 30 : 74, edge = side ? Math.max(middle, keep?.[1] ?? 0, ...list.map((s) => s.m.x)) + out : Math.min(middle, keep?.[0] ?? w, ...list.map((s) => s.m.x)) - out;
        const tall = (list.length - 1) * gap, from = list.length ? Math.min(list[0].m.y, h - tall - 40) : 0;
        const places = list.map(({ m, wide }, k) => { y = Math.max(y + gap, k ? m.y : from, small ? 176 : 72); return { y, x: side ? Math.min(edge, right - wide) : Math.max(edge - wide, 6) }; });
        // None behind what Salty says or the view's buttons: a column over one of them ends above it.
        for (const t of taken) if (places.some((p, k) => p.x < t.right + 6 && p.x + list[k].wide > t.left - 6 && p.y > t.top - 20 && p.y < t.bottom + 20)) for (let k = places.length - 1, low = t.top - 20; k >= 0; k -= 1, low -= gap) places[k].y = Math.min(places[k].y, low);
        list.forEach(({ m, i, wide }, k) => {
          const { x, y } = places[k], tone = COLOR[m.tone ?? "plain"];
          words[i].style.transform = `translate(${x.toFixed(1)}px, ${(y - 13).toFixed(1)}px)`; words[i].style.color = tone;
          const l = lines[i]; l.setAttribute("x1", String(side ? x : x + wide)); l.setAttribute("y1", String(y)); l.setAttribute("x2", String(m.x)); l.setAttribute("y2", String(m.y)); l.setAttribute("stroke", tone);
          dots[i].setAttribute("cx", String(m.x)); dots[i].setAttribute("cy", String(m.y)); dots[i].setAttribute("fill", tone);
        });
      });
      // What's pointed at: its name right over it, on top of the others.
      all.forEach((m, i) => {
        if (!m.over || m.hidden) return;
        const b = words[i], l = lines[i], c = dots[i];
        if (b.textContent !== m.text) b.textContent = m.text;
        b.onclick = null; b.tabIndex = -1; b.style.pointerEvents = "none"; b.style.opacity = l.style.opacity = c.style.opacity = ""; b.style.zIndex = "2"; b.style.color = COLOR.over; b.style.boxShadow = "0 0 0 1.5px #ffc24a";
        const y = Math.max(m.y - 52, small ? 176 : 72), x = Math.min(Math.max(m.x - b.offsetWidth / 2, 6), right - b.offsetWidth);
        b.style.transform = `translate(${x.toFixed(1)}px, ${(y - 13).toFixed(1)}px)`;
        l.setAttribute("x1", String(m.x)); l.setAttribute("y1", String(y + 13)); l.setAttribute("x2", String(m.x)); l.setAttribute("y2", String(m.y)); l.setAttribute("stroke", COLOR.over);
        c.setAttribute("cx", String(m.x)); c.setAttribute("cy", String(m.y)); c.setAttribute("fill", COLOR.over);
      });
    };
    draw();
    return () => { cancelAnimationFrame(id); marks.now = []; marks.pull = marks.keep = null; for (const b of words) b.remove(); svg.replaceChildren(); };
  }, [clear]);
  return <div ref={box} aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden" data-testid="labels"><svg className="absolute inset-0 h-full w-full"><g />
    <g data-pull="" style={{ display: "none" }}><g className="lab-pull"><path d="M26 0H62M50 -11L63 0L50 11" fill="none" stroke="#1a1204" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" /><path d="M26 0H62M50 -11L63 0L50 11" fill="none" stroke="#ffc24a" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" /></g></g>
  </svg><style>{"@keyframes lab-pull{0%,100%{transform:translateX(0)}50%{transform:translateX(9px)}}.lab-pull{animation:lab-pull 1.5s ease-in-out infinite}@media(prefers-reduced-motion:reduce){.lab-pull{animation:none}}"}</style></div>;
}
