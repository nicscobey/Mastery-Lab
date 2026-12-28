import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { HologramCanvas, hologramLimits } from "@/app/ui/labs/guided/hologram-canvas";
import type { View } from "@/app/ui/labs/guided/kit";
import { clampOrbit, type Orbit } from "@/app/ui/labs/shell/camera-rig";
import { emptyHands } from "@/app/ui/labs/shell/hologram/hands";
import { padPlaces } from "@/app/ui/labs/shell/hologram/pad";
import { HOLO_CSS } from "@/app/ui/labs/shell/hologram/screen";
import { faceFront, nudge, resetTurntable } from "@/app/ui/labs/shell/hologram/turntable";
import { ControlsDialog, LabDialog, NUDGE_CSS } from "@/app/ui/labs/shell/lab-dialog";
import { LabLoading } from "@/app/ui/labs/shell/lab-loading";
import { LabMenu } from "@/app/ui/labs/shell/lab-menu";
import { picks, type PickItem } from "@/app/ui/labs/shell/pick";
import { prepareSalty } from "@/app/ui/labs/shell/salty/load";
import { SaltyPanel } from "@/app/ui/labs/shell/salty/salty-panel";
import { preloadStage } from "@/app/ui/labs/shell/stage/stage";
import { useGraphics, useRadio } from "@/app/ui/labs/shell/use-lab-settings";
import { EFFORT, HINTS, INFO, PHASES, PINS, SYSTEMS, TRAYS, judge, outputOf, phaseAt, strokeOf, volumeAt, type Sys } from "./content";
import { type Sex, BodyCard, LayersCard, MuscleCard, PracticeCard, Show, usePractice } from "./dissect-card";
import type { Look } from "./dissect";
import { beat } from "./heart";
import { Labels } from "./labels";
import { useModel, type Part } from "./model";
import { ABS, inSight, nameOf, REGIONS, type Region } from "./regions";
import { bestView, move as moveView, wholePicture, zoom } from "./sight";
import { fitted } from "./fit.ts";
import { PLACED } from "./placed.ts";
import { AnatomyScene, type Frame, type Mode } from "./scene";

// A demo for review, not part of the app: five things a virtual anatomy lab
// could do, at the shared hologram table. Nothing is saved.

const MODES: { id: Mode; name: string; short: string }[] = [
  { id: "dissect", name: "Dissection table", short: "Dissect" },
  { id: "explore", name: "Explore the body", short: "Explore" },
  { id: "build", name: "Put it together", short: "Build" },
  { id: "heart", name: "Heart at work", short: "Heart" },
  { id: "name", name: "Name the part", short: "Name" },
];
const CONTROLS: [string, string][] = [
  ["Drag, or arrow keys", "Turn the view any way, even underneath (dissection table)"],
  ["Scroll or pinch, or + and −", "Zoom in and out, toward the pointer"],
  ["Shift and drag, right-drag, or two fingers", "Slide the picture (dissection table)"],
  ["Q and E", "Tip the view to the side (dissection table)"],
  ["F", "Flip the body over (dissection table)"],
  ["Point at a part, tap it, or Tab", "Light it and see its name (dissection table)"],
  ["N and B", "Peel back the next layer, or lay it back (dissection table)"],
  ["Drag the table or the model, or Q and E", "Turn it (the other activities)"],
  ["Click a part", "See its name and its job"],
  ["Click or pull the gold handle", "Peel back a layer"],
  ["Drag an organ, or click its pad", "Put it in the body"],
  ["Drag the room, or arrow keys", "Look around"],
  ["0", "Back to the best view"],
  ["Tab, then Enter", "Move between the parts or pads, and use one"],
  ["L", "Names on or off (dissection table)"],
  ["D", "Dim the rest, on or off (dissection table)"],
  ["O", "Origin and insertion colors on or off (dissection table)"],
  ["1 to 5", "Go to an activity"],
  ["?", "This list"],
];
const PLACES: Record<string, string> = {
  heart: "Behind the breastbone, between the lungs",
  lungs: "Filling the rib cage, on both sides",
  liver: "Under the ribs, on the body’s right",
  stomach: "Under the ribs, on the body’s left",
  kidneys: "Against the back, each side of the spine",
  brain: "Inside the top of the skull",
  smallintestine: "Coiled in the middle of the belly",
  largeintestine: "Framing the belly: up, across and down",
  bladder: "Low, in the bowl of the hip bones",
};
/** How close each activity starts: the closer view, and a step in from there. Putting organs back needs the pads in sight. */
const ZOOM: Record<Mode, number> = window.innerWidth < 640 ? { dissect: 1, explore: 1.16, build: 1, heart: 1.08, name: 1.16 } : { dissect: 0.74, explore: 0.84, build: 1, heart: 0.88, name: 0.84 };
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const small = "min-h-11 rounded-lg border-[1.5px] px-3 py-1.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";
const Toggle = ({ on, children, ...p }: { on: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" aria-pressed={on} {...p} className={`${small} ${on ? "border-[#4fd2ff] bg-[#0b6ea6] text-white" : "border-[#4f93b3] bg-[#0b1a28] text-[#dcf0f8] hover:bg-[#153047]"}`}>{children}</button>
);
const inputLook = "min-h-11 w-full rounded-lg border-[1.5px] border-[#4f93b3] bg-[#071420] px-3 text-base text-[#eefaff] placeholder:text-[#8fb4c6] focus-visible:outline-2 focus-visible:outline-[#4fd2ff]";

function App() {
  const [mode, setMode] = useState<Mode>(() => (MODES.find((m) => `#${m.id}` === location.hash)?.id ?? "dissect"));
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const since = useRef(0);
  const { graphics, quality, choose, onDecline } = useGraphics(null, started, since);
  const { channel, setChannel } = useRadio(started);
  const [help, setHelp] = useState(false);
  const [credits, setCredits] = useState(false);
  const orbit = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });
  const fps = useRef<HTMLSpanElement>(null);
  const lab = useRef<HTMLDivElement>(null);
  const body = useModel("body");
  const heart = useModel("heart");
  const [regionId, setRegionId] = useState(ABS.id);
  // The body that's chosen, and the one on the table: it changes once the chosen one has loaded.
  const [sex, setSex] = useState<Sex>("male"), [shown, setShown] = useState<Sex>("male");
  const regions = REGIONS_OF[shown], region = REGION[shown][regionId], wanted = REGION[sex][regionId];
  const close = useModel(region.file), cadaver = useModel(CADAVER[shown]), nextClose = useModel(wanted.file), nextBody = useModel(CADAVER[sex]);
  const others = regions.filter((r) => r !== region);
  useModel(others[0].file); useModel(others[1].file);
  useEffect(() => { preloadStage(quality); prepareSalty(quality, "plush"); resetTurntable(); emptyHands(); /* once */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- explore
  const [on, setOn] = useState<ReadonlySet<Sys>>(() => new Set<Sys>(["bone", "lungs", "gut", "heart", "urinary", "nerve"]));
  const [skin, setSkin] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [faded, setFaded] = useState(false);
  const [frame, setFrame] = useState<Frame>("whole");
  const [hovered, setHovered] = useState<string | null>(null);
  const [find, setFind] = useState("");
  // ---- build
  const [placed, setPlaced] = useState<string[]>([]);
  const [tray, setTray] = useState(0);
  const [asking, setAsking] = useState<string | null>(null);
  const [misses, setMisses] = useState(0);
  // ---- heart
  const [effort, setEffort] = useState(0);
  const [pace, setPace] = useState<"slow" | "real" | number>("slow");
  const [inside, setInside] = useState(true);
  const [found, setFound] = useState<Record<string, boolean>>({});
  // ---- name it
  const [at, setAt] = useState(0);
  const [marks, setMarks] = useState<(null | "first" | "second" | "told")[]>(() => PINS.map(() => null));
  // ---- Salty
  const [line, setLine] = useState({ text: "", seq: 0, mood: "happy" as "happy" | "worried" | "excited" | "thinking" });
  const say = useCallback((text: string, mood: "happy" | "worried" | "excited" | "thinking" = "happy") => setLine((l) => ({ text, mood, seq: l.seq + 1 })), []);
  const [heard, setHeard] = useState(0);
  const [saltyVisible, setSaltyVisible] = useState(true);
  const voice = useRef(0);
  const slot = useRef<HTMLButtonElement>(null);

  // ---- the dissection table
  const [layers, setLayers] = useState(0);
  if (sex !== shown && nextBody.model && nextClose.model) { setShown(sex); setLayers(0); }
  const chooseBody = (s: Sex) => { if (s === sex) return; setSex(s); setPointed(null); say(s === "female" ? "Here’s the female body. Choose where to look." : "Here’s the male body. Choose where to look."); };
  const [alone, setAloneMuscle] = useState<string | null>(null);
  const [labels, setLabels] = useState(true), [colors, setColors] = useState(false), [through, setThrough] = useState(false);
  const [practicing, setPracticing] = useState(false);
  const [flip, setFlip] = useState(false), [far, setFar] = useState(false), [dim, setDim] = useState(true), [pointed, setPointed] = useState<string | null>(null);
  const [work, setWork] = useState<{ muscle: string; seq: number; on?: boolean } | null>(null);
  const plays = useRef(0);
  const play = useCallback((muscle: string, on = false) => { plays.current += 1; setWork({ muscle, seq: plays.current, on }); }, []);
  const practice = usePractice(region, say, play);
  const openTo = useCallback((n: number) => { setWork(null); setPointed(null); setLayers((was) => { if (n > was) say(region.layers[n - 1].says, n === region.layers.length ? "excited" : "happy"); return n; }); }, [say, region]);
  const goTo = (id: string) => { const r = regions.find((x) => x.id === id)!; if (r !== region) { setRegionId(id); setLayers(0); } setFlip(false); setPointed(null); bestView(); Object.assign(orbit.current, { yaw: 0, pitch: 0 }); setWork(null); setAloneMuscle(null); setPracticing(false); practice.stop(); faceFront(); setZoomed(true); say(r === region && layers ? "Back in. Your layers are how you left them." : r.hello); };
  const wholeBody = () => { wholePicture(); setPointed(null); setZoomed(false); setWork(null); setAloneMuscle(null); setPracticing(false); practice.stop(); faceFront(); say("Here’s the whole body again. Choose where to look next."); };
  const lookAt = useCallback((muscle: string) => { setWork(null); setPointed(null); setAloneMuscle(muscle); setColors(true); }, []);
  // It starts with the whole body on the table. Choosing a region goes in: the room fades out and that part fills the screen.
  const [zoomed, setZoomed] = useState(false);
  const look = useMemo<Look>(() => (practicing ? practice.look ?? { view: "layers" } : alone ? { view: "alone", muscle: alone, ends: colors, through } : { view: "layers" }), [practicing, practice.look, alone, colors, through]);
  /** Names and colors would give a question's answer away: off until it's answered. */
  const asking_ = practicing && !!practice.ask && !practice.done;
  /** The layer, or the muscle, that's looked at now. */
  const facing = alone ? region.layers.find((l) => l.muscle === alone) : practicing ? (practice.ask && practice.ask.skill !== "origin" && practice.ask.skill !== "insertion" ? region.layers.find((l) => l.muscle === practice.ask!.muscle) : undefined) : region.layers[Math.min(layers, region.layers.length - 1)];
  const onBack = facing?.turn === 180;
  const turnOver = useCallback(() => { setPointed(null); setFlip((v) => !v); }, []);
  /** The view moves only when asked: here, to the best side of the layer, turning the body over if it's on the back. */
  const best = useCallback(() => { setFlip(zoomed && onBack); bestView(); if (!zoomed) { wholePicture(); Object.assign(orbit.current, { yaw: 0, pitch: 0, zoom: ZOOM.dissect }); } }, [zoomed, onBack, setFlip, orbit]);
  const [seen, setSeen] = useState(""), asked = `${practicing} ${practice.at}`;
  if (seen !== asked) { setSeen(asked); setPointed(null); }

  const go = useCallback((m: Mode) => {
    setMode(m);
    setAsking(null); setZoomed(false); setFlip(false); setPointed(null); setWork(null); setAloneMuscle(null); setPracticing(false);
    history.replaceState(null, "", `#${m}`);
    faceFront();
    orbit.current = Object.assign(orbit.current, { yaw: 0, pitch: 0, zoom: ZOOM[m] });
    say(
      m === "dissect" ? "This is the dissection table. In a real lab, someone gave their body so that others could learn, so we work with care. Click a part of the body to go in. Drag to look round it."
        : m === "explore" ? "This is a body in layers. Click any part to see its name and what it does. Drag the table to look from behind."
        : m === "build" ? "Someone took this body apart! Drag each organ to where it belongs. Or click its pad and tell me where it goes."
        : m === "heart" ? "Here’s a heart, opened up. Blue blood is on its way to the lungs. Red blood has been there, and goes out to the body."
        : "One part is lit. Type its name. Turn the table if you can’t see it well.",
    );
  }, [say]);
  const start = () => { since.current = performance.now(); setStarted(true); go(mode); lab.current?.focus(); };

  const pick = useCallback((p: Part) => { setPicked(p.key ?? p.name); }, []);
  const names = useMemo(() => {
    const m = new Map<string, { id: string; name: string; sys: Sys }>();
    for (const p of body.model?.parts ?? []) if (p.sys !== "skin") m.set(p.key ?? p.name, { id: p.key ?? p.name, name: (p.key && INFO[p.key]?.name) || p.name, sys: p.sys });
    return m;
  }, [body.model]);
  const hits = find.trim() ? [...names.values()].filter((n) => [n.name, ...(INFO[n.id]?.also ?? [])].some((x) => x.toLowerCase().includes(find.trim().toLowerCase()))).slice(0, 5) : [];

  const attempt = useCallback((key: string, right: boolean) => {
    setAsking(null);
    if (!right) { setMisses((n) => n + 1); say(`Not quite. ${HINTS[key]}`, "worried"); return false; }
    setPlaced((l) => {
      const next = [...l, key];
      const left = TRAYS[tray].filter((k) => !next.includes(k)).length;
      if (!left) window.setTimeout(() => { setTray((t) => t + 1); if (tray + 1 < TRAYS.length) faceFront(); }, 900);
      return next;
    });
    say(`Yes! ${INFO[key].name}: ${INFO[key].job[0].toLowerCase()}${INFO[key].job.slice(1)}`, "excited");
    return true;
  }, [say, tray]);

  // The beat's speed: stopped at a part of it, slowed down, or as it really is.
  const now = EFFORT[effort];
  useEffect(() => {
    if (typeof pace === "number") { beat.rate = 0; beat.t = [0.3, 0.57, 0.84][pace]; }
    else beat.rate = still() && pace === "real" ? 0.25 : pace === "real" ? now.rate / 60 : (now.rate / 60) * 0.22;
  }, [pace, now]);

  // The pads, by click or by Tab and Enter.
  useEffect(() => {
    const items: Record<string, PickItem> = {};
    if (mode === "build") for (const k of TRAYS[tray] ?? []) if (!placed.includes(k)) items[k] = { label: `Place the ${INFO[k].name.toLowerCase()}`, activate: () => setAsking(k) };
    picks.setItems(items);
  });
  useEffect(() => {
    if (!started) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, select, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") { setHelp(false); setCredits(false); setAsking(null); return; }
      if (mode === "dissect" && zoomed && !practicing && t === lab.current && (e.key === "Tab" || (e.key === "Enter" && pointed))) {
        if (e.key === "Enter") { const m = region.layers.find((l) => l.id === pointed)?.muscle; if (m && !alone) { e.preventDefault(); lookAt(m); } return; }
        const list = alone ? [] : inSight(region, layers), i = (pointed ? list.indexOf(pointed) : e.shiftKey ? list.length : -1) + (e.shiftKey ? -1 : 1);
        if (i >= 0 && i < list.length) { e.preventDefault(); setPointed(list[i]); } else setPointed(null);
        return;
      }
      if (e.key === "Tab" && t === lab.current) {
        const list = picks.tabbable(), f = picks.getState().focused, i = (f ? list.indexOf(f) : -1) + (e.shiftKey ? -1 : 1);
        if (i >= 0 && i < list.length) { e.preventDefault(); picks.focus(list[i]); } else picks.focus(null);
        return;
      }
      if (e.key === "Enter" && picks.getState().focused && t === lab.current) { e.preventDefault(); return picks.activate(picks.getState().focused!); }
      if (/^[1-5]$/.test(e.key)) return go(MODES[Number(e.key) - 1].id);
      if (mode === "dissect" && !practicing && /^l$/i.test(e.key)) return setLabels((v) => !v);
      if (mode === "dissect" && !practicing && /^o$/i.test(e.key)) return setColors((v) => !v);
      if (e.key === "?") return setHelp((h) => !h);
      if (mode === "dissect" && /^f$/i.test(e.key)) return turnOver();
      if (mode === "dissect" && zoomed && !practicing && /^d$/i.test(e.key)) return setDim((v) => !v);
      if (mode === "dissect" && zoomed && !practicing && !alone && /^n$/i.test(e.key)) { if (layers < region.layers.length) openTo(layers + 1); return; }
      if (mode === "dissect" && zoomed && !practicing && !alone && /^b$/i.test(e.key)) { if (layers) openTo(layers - 1); return; }
      if (mode === "dissect" && e.key === "0") return best();
      if (mode === "dissect" && /^[+=-]$/.test(e.key)) return zoom(e.key === "-" ? 1.25 : 0.8, window.innerWidth < 640 ? 0 : -0.2, window.innerWidth < 640 ? 0.42 : 0);
      if (mode === "dissect" && zoomed) {
        const by = ({ ArrowLeft: [-0.16, 0], ArrowRight: [0.16, 0], ArrowUp: [0, -0.16], ArrowDown: [0, 0.16], q: [0, 0, 0.16], e: [0, 0, -0.16] } as Record<string, [number, number, number?]>)[e.key.length === 1 ? e.key.toLowerCase() : e.key];
        if (by && !t.closest("[role=dialog]")) { e.preventDefault(); return moveView(...by); }
      }
      if (mode === "dissect" && /^[qe]$/i.test(e.key)) { Object.assign(orbit.current, clampOrbit(hologramLimits("viewer"), { ...orbit.current, yaw: orbit.current.yaw + (e.key.toLowerCase() === "q" ? -0.2 : 0.2) })); return; }
      if (/^[qe]$/i.test(e.key)) return nudge(e.key.toLowerCase() === "q" ? -1 : 1, still());
      if (e.key === "0") faceFront();
      const o = orbit.current;
      const look: Record<string, Partial<Orbit>> = { ArrowLeft: { yaw: o.yaw + 0.08 }, ArrowRight: { yaw: o.yaw - 0.08 }, ArrowUp: { pitch: o.pitch + 0.06 }, ArrowDown: { pitch: o.pitch - 0.06 }, "+": { zoom: o.zoom * 0.9 }, "=": { zoom: o.zoom * 0.9 }, "-": { zoom: o.zoom / 0.9 }, "0": { yaw: 0, pitch: 0, zoom: ZOOM[mode] } };
      if (look[e.key] && !t.closest("[role=dialog]")) { e.preventDefault(); Object.assign(o, clampOrbit(hologramLimits(mode === "build" ? "overview" : "viewer"), { ...o, ...look[e.key] })); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [started, go, mode, practicing, zoomed, pointed, region, layers, alone, openTo, lookAt, turnOver, best]);

  const targets = useMemo(() => {
    const l = mode === "build" ? (TRAYS[tray] ?? []) : [];
    const p = padPlaces(l.length);
    return Object.fromEntries(l.map((k, i) => [k, { at: p[i] }]));
  }, [mode, tray]);
  const view: View = mode === "build" ? "overview" : "viewer";
  const pinned = PINS[at];
  const failed = body.failed || close.failed || cadaver.failed || nextClose.failed || nextBody.failed || (mode === "heart" && heart.failed);

  return (
    <div className="isolate lab-scene lab-holo fixed inset-0 bg-slate-900" data-testid="lab-shell">
      <style>{NUDGE_CSS + HOLO_CSS}</style>
      <div ref={lab} tabIndex={0} role="application" aria-label="The anatomy lab at the hologram table. Press question mark for all the controls." className="absolute inset-0 overflow-hidden outline-none" onPointerDown={(e) => { picks.focus(null); if (e.target instanceof HTMLCanvasElement) lab.current?.focus({ preventScroll: true }); }}>
        <HologramCanvas
          view={view} quality={quality} onDecline={onDecline} fpsRef={fps} onReady={() => setReady(true)} orbit={orbit} mark={null} piece={0.034} targets={targets}
          salty={{ furStyle: "plush", mood: line.mood, gesture: line.mood === "excited" ? "cheer" : line.mood === "worried" ? "think" : "rest", at: null, speaking: heard !== line.seq, lineKey: line.seq, watch: null, voice, slot, onVisible: setSaltyVisible, keepClear: null }}
        >
          {body.model && (
            <AnatomyScene
              on={started} mode={mode} body={body.model} heart={heart.model} close={close.model} cadaver={cadaver.model}
              dissect={{ flip, lies: PLACED[shown], onFar: setFar, dim, pointed, onPoint: setPointed, naming: !asking_, labels: labels && !asking_, colors, regions, onRegion: goTo, region, look, zoomed, open: layers, onOpen: openTo, work, onPick: (id) => { const m = region.layers.find((l) => l.id === id)?.muscle; if (m) lookAt(m); }, onPlace: practice.placed }}
              explore={{ on, skin, picked, alone: faded, frame, pick, hover: (p) => setHovered(p ? (p.key ?? p.name) : null) }}
              build={{ placed, tray, try: attempt }}
              beat={{ inside, words: inside }}
              pin={pinned ? { part: pinned.key, done: marks[at] !== null } : null}
            />
          )}
        </HologramCanvas>
        <span ref={fps} className="hidden" />
        {started && mode === "dissect" && <Labels clear="[data-testid=live-controls]" />}

        {!started && <LabLoading ready={ready && !!body.model && ((!!close.model && !!cadaver.model) || started)} guided onStart={start} />}
        {failed && <p role="alert" className="absolute inset-x-4 top-20 z-[60] mx-auto max-w-md rounded-xl bg-[#3a1517] p-4 text-[#ffd9d5]">The 3D model didn’t load. Check the connection, then reload the page.</p>}

        <nav aria-label="Activities" className="absolute top-3 left-3 sm:right-32 sm:left-auto z-40 flex gap-1 rounded-xl bg-[#071420]/90 p-1 ring-1 ring-[#24516c]">
          {MODES.map((m, i) => (
            <button key={m.id} type="button" aria-current={mode === m.id ? "page" : undefined} onClick={() => go(m.id)} title={`Press ${i + 1}`} className={`min-h-11 rounded-lg px-3 text-sm font-semibold max-sm:px-1 max-sm:text-[13px] ${mode === m.id ? "bg-[#0b6ea6] text-white" : "text-[#cfe6f0] hover:bg-[#153047]"}`}>
              <span className="max-lg:hidden">{m.name}</span><span className="lg:hidden">{m.short}</span>
            </button>
          ))}
        </nav>
        {started && mode === "dissect" && (
          <div className="absolute top-20 left-3 z-40 flex gap-2 sm:top-3 lg:max-w-[30rem]" role="group" aria-label="The view">
            {zoomed && <button type="button" className={`${secondaryButtonClass} max-sm:px-2.5 max-sm:text-sm`} onClick={wholeBody}>Whole body</button>}
            <button type="button" title="Press F" className={`${secondaryButtonClass} max-sm:px-2.5 max-sm:text-sm`} onClick={turnOver}>Flip the body</button>
            {zoomed && <button type="button" title="Press 0" className={`${secondaryButtonClass} max-sm:px-2.5 max-sm:text-sm`} onClick={best}>Best view</button>}
          </div>
        )}
        {started && mode === "dissect" && <p className="sr-only" role="status" data-testid="pointed">{pointed && !asking_ ? nameOf(region, pointed) : ""}</p>}
        <div className="absolute top-3 right-3 z-50">
          <LabMenu graphics={graphics} quality={quality} onGraphics={choose} channel={channel} onChannel={setChannel} items={(close) => (
            <p className="text-xs leading-snug text-slate-600" data-testid="credit-line">
              3D models: BodyParts3D, © The Database Center for Life Science licensed under <a className="underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC Attribution 4.0 International</a>. Heart, lungs, and the female skin and hip bones: Human Reference Atlas, HuBMAP, <a className="underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. Changed for this lab.{" "}
              <button type="button" className="underline" onClick={() => { close(); setCredits(true); }}>More</button>
            </p>
          )} onControls={() => setHelp(true)} onLeave={() => say("This is a demo, so there’s nowhere to leave to. Close the page when you’re done.")} />
        </div>

        {started && (
          <section aria-label={MODES.find((m) => m.id === mode)!.name} data-testid="live-controls" className="absolute z-30 overflow-auto rounded-2xl bg-[#0b1a28]/95 p-4 text-[#dff1f8] shadow-xl ring-1 ring-[#24516c] max-sm:inset-x-2 max-sm:bottom-2 max-sm:h-[36%] sm:top-20 sm:right-3 sm:max-h-[calc(100%-6rem)] sm:w-[340px]">
            {mode === "dissect" && (
              !zoomed ? <BodyCard onRegion={goTo} sex={sex} shown={shown} onSex={chooseBody} /> : <div className="flex flex-col">
                {!practicing && <Show labels={labels} onLabels={() => setLabels((v) => !v)} colors={colors} onColors={() => setColors((v) => !v)} {...(alone ? { through, onThrough: () => setThrough((v) => !v) } : { dim, onDim: () => setDim((v) => !v) })} />}
                {practicing ? <PracticeCard region={region} p={practice} far={far && look.view !== "places"} onShow={best} onBack={() => { setPracticing(false); setWork(null); }} />
                : alone ? <MuscleCard m={region.muscles.find((m) => m.id === alone)!} working={!!work} onWork={() => (work ? setWork(null) : play(alone, true))} onBack={() => { setAloneMuscle(null); setWork(null); }} />
                : <LayersCard region={region} open={layers} onOpen={openTo} onLook={lookAt} onPractice={() => setPracticing(true)} onBody={wholeBody} say={say} far={far} onShow={best} />}</div>
            )}
            {mode === "explore" && (
              <>
                {picked && names.has(picked) ? (
                  <div aria-live="polite" className="border-b border-[#24516c] pb-3" data-testid="part-card">
                    <p className="flex items-center gap-2 text-sm text-[#a9cddd]"><Dot sys={names.get(picked)!.sys} />{SYSTEMS.find((s) => s.id === names.get(picked)!.sys)?.name}</p>
                    <h2 className="text-2xl font-bold text-white">{names.get(picked)!.name}</h2>
                    <p className="mt-1 text-[15px] leading-snug">{INFO[picked]?.job ?? "A smaller part. In the real lab, the teacher chooses which of these come with a description."}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Toggle on={faded} onClick={() => setFaded((a) => !a)}>Fade the rest</Toggle>
                      <button type="button" className={`${small} border-transparent text-[#8fe4ff]`} onClick={() => { setPicked(null); setFaded(false); }}>Clear</button>
                    </div>
                  </div>
                ) : <p className="border-b border-[#24516c] pb-3 text-[15px]">{hovered && names.has(hovered) ? <b className="text-white">{names.get(hovered)!.name}</b> : "Click a part of the body."}</p>}
                <label className="mt-3 block text-sm font-semibold">Find a part
                  <input id="find" className={`${inputLook} mt-1`} value={find} onChange={(e) => setFind(e.target.value)} placeholder="femur, kneecap, liver…" autoComplete="off" />
                </label>
                {find.trim() && (
                  <ul className="mt-1">
                    {hits.map((h) => <li key={h.id}><button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left hover:bg-[#153047]" onClick={() => { setPicked(h.id); setFaded(true); setFind(""); }}><Dot sys={h.sys} />{h.name}</button></li>)}
                    {!hits.length && <li className="px-2 py-2 text-sm">Nothing here by that name. Try a shorter word.</li>}
                  </ul>
                )}
                <p className="mt-3 text-sm font-semibold">Layers</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {SYSTEMS.map((s) => <Toggle key={s.id} on={on.has(s.id)} onClick={() => setOn((o) => { const n = new Set(o); if (!n.delete(s.id)) n.add(s.id); return n; })}><span className="flex items-center gap-1.5"><Dot sys={s.id} />{s.name}</span></Toggle>)}
                  <Toggle on={skin} onClick={() => setSkin((v) => !v)}>Outline of the skin</Toggle>
                </div>
                <div className="mt-3 flex gap-1.5">
                  <Toggle on={frame === "whole"} onClick={() => setFrame("whole")}>Whole body</Toggle>
                  <Toggle on={frame === "upper"} onClick={() => setFrame("upper")}>Head and trunk</Toggle>
                </div>
              </>
            )}

            {mode === "build" && (
              tray >= TRAYS.length ? (
                <div aria-live="polite">
                  <h2 className="text-2xl font-bold text-white">All nine are back</h2>
                  <p className="mt-1">{misses === 0 ? "And every one on the first try." : `With ${misses} wrong ${misses === 1 ? "try" : "tries"} along the way.`}</p>
                  <button type="button" className={`${primaryButtonClass} mt-4`} onClick={() => { setPlaced([]); setTray(0); setMisses(0); faceFront(); }}>Take it apart again</button>
                </div>
              ) : (
                <>
                  <p className="text-sm text-[#a9cddd]">Set {tray + 1} of {TRAYS.length}</p>
                  {asking ? (
                    <>
                      <h2 className="text-xl font-bold text-white">Where does the {INFO[asking].name.toLowerCase()} go?</h2>
                      <div className="mt-3 grid gap-2">
                        {[...TRAYS[tray]].sort((a, b) => PLACES[a].localeCompare(PLACES[b])).map((k) => <button key={k} type="button" className={`${small} border-[#4f93b3] bg-[#0b1a28] text-left hover:bg-[#153047]`} onClick={() => attempt(asking, k === asking)}>{PLACES[k]}</button>)}
                      </div>
                      <button type="button" className={`${small} mt-2 border-transparent text-[#8fe4ff]`} onClick={() => setAsking(null)}>Cancel</button>
                    </>
                  ) : (
                    <>
                      <h2 className="text-xl font-bold text-white">Put each organ where it belongs</h2>
                      <p className="mt-1 text-[15px]">Drag one from the table’s edge into the body, or choose it here.</p>
                      <ul className="mt-3 grid gap-2">
                        {TRAYS[tray].map((k) => <li key={k}>{placed.includes(k) ? <p className="min-h-11 py-2 font-semibold text-[#6fe9ab]">✓ {INFO[k].name}</p> : <button type="button" className={`${small} w-full border-[#4f93b3] bg-[#0b1a28] text-left hover:bg-[#153047]`} onClick={() => setAsking(k)}>{INFO[k].name}</button>}</li>)}
                      </ul>
                      <p className="mt-2 text-sm text-[#a9cddd]">The body faces you, so its left side is on your right.</p>
                    </>
                  )}
                </>
              )
            )}

            {mode === "heart" && (heart.model ? <HeartCard {...{ effort, setEffort, pace, setPace, inside, setInside, found, setFound, say }} /> : <p>Loading the heart…</p>)}

            {mode === "name" && <NameCard key={at} {...{ at, marks }} onMark={(m) => { setMarks((l) => l.map((x, i) => (i === at ? m : x))); say(m === "told" ? `It’s the ${INFO[pinned.key].name.toLowerCase()}. ${INFO[pinned.key].job}` : `Right! ${INFO[pinned.key].job}`, m === "told" ? "thinking" : "excited"); }} onNext={() => { setAt((i) => i + 1); faceFront(); }} onAgain={() => { setAt(0); setMarks(PINS.map(() => null)); }} />}
          </section>
        )}

        {started && (
          <div className="pointer-events-none absolute bottom-4 left-3 z-20 max-sm:bottom-[calc(36%+1rem)] max-sm:left-2" data-testid="bottom-dock"><div data-lab-overlay>
            <SaltyPanel text={heard === line.seq ? null : line.text} lastText={line.text} seq={line.seq} task={null} portrait={!saltyVisible || (mode === "dissect" && zoomed)} finished={false} onNext={() => setHeard(line.seq)} onReplay={() => { setHeard(0); setLine((l) => ({ ...l, seq: l.seq + 1 })); }} enterTaken={false} onKeysBack={() => lab.current?.focus()} voice={voice} slot={slot} />
          </div></div>
        )}
        {help && <ControlsDialog controls={CONTROLS} onClose={() => setHelp(false)} />}
        {credits && (
          <LabDialog title="About the 3D models" onClose={() => setCredits(false)} testId="credits">
            <div className="space-y-3 text-[15px] leading-normal">
              <p><b>The body:</b> BodyParts3D, © The Database Center for Life Science, licensed under CC Attribution 4.0 International. <a className="underline" href="https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html">Source and license</a></p>
              <p><b>The heart{LUNGS ? " and the lungs" : ""}:</b> Human Reference Atlas 3D Reference Object Library, HuBMAP, licensed under CC BY 4.0. <a className="underline" href="https://lod.humanatlas.io/ref-organ/heart-male/v1.3">Source and license</a></p>
              <p><b>The female skin and hip bones:</b> the same library. <a className="underline" href="https://lod.humanatlas.io/ref-organ/skin-female/v1.3">Source and license</a></p>
              <p>Changed for this lab: simplified, recolored and resized. The vessels around the beating heart are drawn simply, not to scale.{LUNGS ? " The lungs come from a different body and were fitted to this one." : ""}</p>
              {REGIONS.map((r) => <p key={r.id}><b>{r.name}:</b> {r.note}</p>)}
              <p>The fibers on the dissection table’s muscles are drawn on.</p>
              <p>The heart’s numbers are typical, rounded values for a healthy teenager, not measurements of one person.</p>
            </div>
          </LabDialog>
        )}
      </div>
    </div>
  );
}
const LUNGS = true;
const CADAVER = { male: "cadaver", female: "cadaver-f" }, REGIONS_OF = { male: REGIONS, female: REGIONS.map(fitted) };
const byId = (l: readonly Region[]) => Object.fromEntries(l.map((r) => [r.id, r])), REGION = { male: byId(REGIONS), female: byId(REGIONS_OF.female) };

const Dot = ({ sys }: { sys: Sys }) => <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: SYSTEMS.find((s) => s.id === sys)?.color }} />;

function HeartCard({ effort, setEffort, pace, setPace, inside, setInside, found, setFound, say }: {
  effort: number; setEffort: (n: number) => void; pace: "slow" | "real" | number; setPace: (p: "slow" | "real" | number) => void; inside: boolean; setInside: (f: (b: boolean) => boolean) => void;
  found: Record<string, boolean>; setFound: (f: (r: Record<string, boolean>) => Record<string, boolean>) => void; say: (t: string, m?: "happy" | "worried" | "excited" | "thinking") => void;
}) {
  const now = EFFORT[effort];
  const [phase, setPhase] = useState(0);
  const [typed, setTyped] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const dot = useRef<SVGCircleElement>(null);
  const W = 300, H = 84, y = (v: number) => H - 8 - ((v - 20) / 130) * (H - 16);
  useEffect(() => {
    let id = 0;
    const run = () => { setPhase(phaseAt(beat.t)); dot.current?.setAttribute("cx", String(beat.t * W)); dot.current?.setAttribute("cy", String(y(volumeAt(EFFORT[effort], beat.t)))); id = requestAnimationFrame(run); };
    run();
    return () => cancelAnimationFrame(id);
  }, [effort]);
  const check = () => {
    const n = parseFloat(typed.replace(",", "."));
    const liters = n > 1000 ? n / 1000 : n;
    if (!Number.isFinite(n)) return say("Type a number first: beats per minute times the blood in each beat.", "thinking");
    if (Math.abs(liters - outputOf(now)) < 0.06) { setFound((f) => ({ ...f, [now.id]: true })); setTyped(""); return say(`Right! ${now.rate} beats × ${strokeOf(now)} mL is ${(now.rate * strokeOf(now)).toLocaleString("en-US")} mL, or ${outputOf(now)} liters, every minute.`, "excited"); }
    say(`Not quite. Multiply the heart rate (${now.rate}) by the blood per beat (${strokeOf(now)} mL). Then divide by 1,000 to get liters.`, "worried");
  };
  const all = EFFORT.every((e) => found[e.id]);
  const line = Array.from({ length: 61 }, (_, i) => `${(i / 60) * W},${y(volumeAt(now, i / 60)).toFixed(1)}`).join(" ");
  return (
    <>
      <p className="text-sm font-semibold">What is this person doing?</p>
      <div className="mt-1 flex flex-wrap gap-1.5">{EFFORT.map((e, i) => <Toggle key={e.id} on={i === effort} onClick={() => { setEffort(i); setTyped(""); }}>{e.name}{found[e.id] ? " ✓" : ""}</Toggle>)}</div>
      <p className="mt-3 text-sm font-semibold">Watch the beat</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        <Toggle on={pace === "slow"} onClick={() => setPace("slow")}>Slow motion</Toggle>
        <Toggle on={pace === "real"} onClick={() => setPace("real")}>Real speed</Toggle>
        <Toggle on={typeof pace === "number"} onClick={() => setPace(typeof pace === "number" ? (pace + 1) % 3 : 0)}>{typeof pace === "number" ? "Next step" : "Step by step"}</Toggle>
        <Toggle on={inside} onClick={() => setInside((v) => !v)}>See inside</Toggle>
      </div>
      {pace !== "real" && (
        <div className="mt-3 min-h-[7.5rem] rounded-xl bg-[#12293c] p-3 text-[15px] leading-snug" data-testid="phase">
          <p className="font-bold text-white">{phase + 1}. {PHASES[phase].name}</p>
          <p className="mt-1">{PHASES[phase].says}</p>
          <p className="mt-1 text-sm text-[#ffd98a]">{PHASES[phase].valves}</p>
        </div>
      )}
      <figure className="mt-3">
        <figcaption className="text-sm font-semibold">Blood in the left ventricle, in one beat</figcaption>
        <svg viewBox={`-34 0 ${W + 40} ${H}`} className="mt-1 w-full" role="img" aria-label={`It fills to ${now.full} mL and squeezes down to ${now.left} mL.`}>
          {[now.full, now.left].map((v) => <g key={v}><line x1={0} x2={W} y1={y(v)} y2={y(v)} stroke="#37718f" strokeDasharray="3 4" /><text x={-4} y={y(v) + 4} textAnchor="end" fontSize={12} fill="#a9cddd">{v}</text></g>)}
          <polyline points={line} fill="none" stroke="#ff7b7b" strokeWidth={2.5} />
          <circle ref={dot} r={5} fill="#fff" />
        </svg>
        <p className="text-sm">Heart rate: <b className="text-white">{now.rate} beats per minute</b></p>
        <p className="text-sm">{now.full} mL full − {now.left} mL left = <b className="text-white">{strokeOf(now)} mL per beat</b></p>
      </figure>
      <div className="mt-3 border-t border-[#24516c] pt-3">
        {!found[now.id] ? (
          <form onSubmit={(e) => { e.preventDefault(); check(); }}>
            <label className="block text-[15px] font-semibold" htmlFor="liters">How much blood does this heart pump in a minute?</label>
            <div className="mt-2 flex items-center gap-2"><input id="liters" className={inputLook} inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /><span>L</span><button type="submit" className={primaryButtonClass}>Check</button></div>
          </form>
        ) : !all ? (
          <p className="text-[15px]"><b className="text-[#6fe9ab]">✓ {outputOf(now)} L a minute.</b> Now try {EFFORT.filter((e) => !found[e.id]).map((e) => e.name.toLowerCase()).join(" and ")}.</p>
        ) : (
          <div>
            <p className="text-[15px] font-semibold">Running pumps almost 4 times as much as resting ({outputOf(EFFORT[2])} L and {outputOf(EFFORT[0])} L). Which changed more?</p>
            <div className="mt-2 flex flex-wrap gap-2">{["Heart rate", "Blood per beat"].map((a) => <Toggle key={a} on={answer === a} onClick={() => { setAnswer(a); say(a === "Heart rate" ? "Right! The rate went up 2.4 times, from 70 to 170. The blood per beat went up 1.6 times, from 70 to 110 mL." : "It did go up, from 70 to 110 mL. That’s 1.6 times. Now compare the heart rate: 70 to 170.", a === "Heart rate" ? "excited" : "thinking"); }}>{a}</Toggle>)}</div>
          </div>
        )}
      </div>
    </>
  );
}

function NameCard({ at, marks, onMark, onNext, onAgain }: { at: number; marks: (null | "first" | "second" | "told")[]; onMark: (m: "first" | "second" | "told") => void; onNext: () => void; onAgain: () => void }) {
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const pin = PINS[at];
  if (!pin) {
    const score = marks.filter((m) => m === "first" || m === "second").length;
    return (
      <div aria-live="polite">
        <h2 className="text-2xl font-bold text-white">{score} of {PINS.length} named</h2>
        <ul className="mt-3 grid gap-1.5">{PINS.map((p, i) => <li key={p.key} className="flex justify-between gap-3"><span>{INFO[p.key].name}</span><span className={marks[i] === "told" ? "text-[#ffb27a]" : "text-[#6fe9ab]"}>{marks[i] === "first" ? "first try" : marks[i] === "second" ? "second try" : "practice this"}</span></li>)}</ul>
        <button type="button" className={`${primaryButtonClass} mt-4`} onClick={onAgain}>Try it again</button>
      </div>
    );
  }
  const mark = marks[at];
  const check = () => {
    const r = judge(pin.key, typed);
    if (!typed.trim()) return setNote("Type a name first.");
    if (r === "right") return onMark(tries ? "second" : "first");
    if (r === "spelling") return setNote("So close: check the spelling. This doesn’t count as a try.");
    if (tries) return onMark("told");
    setTries(1);
    setNote(`Not that one. A clue: ${pin.clue}`);
  };
  return (
    <>
      <p className="text-sm text-[#a9cddd]">Part {at + 1} of {PINS.length}</p>
      {mark ? (
        <div aria-live="polite">
          <h2 className={`text-2xl font-bold ${mark === "told" ? "text-[#ffb27a]" : "text-[#6fe9ab]"}`}>{mark === "told" ? "" : "✓ "}{INFO[pin.key].name}</h2>
          <p className="mt-1 text-[15px]">{INFO[pin.key].job}</p>
          <button type="button" autoFocus className={`${primaryButtonClass} mt-4`} onClick={onNext}>{at + 1 < PINS.length ? "Next part" : "See how it went"}</button>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); check(); }}>
          <label htmlFor="name" className="block text-xl font-bold text-white">What is the lit part called?</label>
          <input id="name" className={`${inputLook} mt-3`} value={typed} onChange={(e) => { setTyped(e.target.value); setNote(null); }} autoComplete="off" autoCapitalize="off" spellCheck={false} />
          <p role="status" className="mt-2 min-h-6 text-[15px] text-[#ffd98a]">{note}</p>
          <button type="submit" className={`${primaryButtonClass} mt-1`}>Check</button>
          <p className="mt-3 text-sm text-[#a9cddd]">Everyday names count too: “kneecap” is right for the patella.</p>
        </form>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
