"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { getDissection, handInDissection, startDissection, type DissectionHandIn } from "@/lib/dissection-attempt-actions";
import type { LabAccess } from "@/lib/labs/access";
import { currentTask, openingSaid, resolve } from "@/lib/labs/core/guide";
import { dissectionBriefing, dissectionGuide, OPENING, WELCOME_BACK, type DissectionSnapshot } from "@/lib/labs/dissection/guide";
import { regionIdOf } from "@/lib/labs/dissection/labs";
import { drawPractical, lower, stationsIn } from "@/lib/labs/dissection/practical";
import type { BoneList } from "@/lib/labs/dissection/bones";
import { inSight, nameOf, stepsOf } from "@/lib/labs/dissection/region";
import { BODIES, regionOn, regionsOn, type Sex } from "@/lib/labs/dissection/regions";
import type { ResumeState } from "@/lib/labs/dissection/resume";
import { parseRows, type LabEvent, type SavedDissection } from "@/lib/labs/dissection/saved";
import { scoreAttempt, TRIES, type DissectionRecord, type LayerRow, type Score } from "@/lib/labs/dissection/scoring";
import { labPageHref } from "@/lib/labs/registry";
import { HologramCanvas, hologramLimits } from "../guided/hologram-canvas";
import { TANK_AT } from "../guided/things";
import type { SyncSnapshot } from "../shell/attempt-sync";
import { clampOrbit, type Orbit } from "../shell/camera-rig";
import { createGuideStore } from "../shell/guide/guide-store";
import { HandInDialog } from "../shell/hand-in";
import { emptyHands, hands } from "../shell/hologram/hands";
import { setSkin } from "./tissue";
import { askedTone, drawTone } from "@/lib/labs/dissection/skin";
import { PROJECTOR } from "../shell/hologram/places";
import { HOLO_CSS } from "../shell/hologram/screen";
import { HologramTable } from "../shell/hologram/table";
import { resetTurntable } from "../shell/hologram/turntable";
import { BackToBench } from "../shell/hud/back-to-bench";
import { BottomDock } from "../shell/hud/bottom-dock";
import { ObjectiveTracker, type TrialDot } from "../shell/hud/objective-tracker";
import { ControlsDialog, LabDialog, NUDGE_CSS } from "../shell/lab-dialog";
import { LabLoading } from "../shell/lab-loading";
import { LabMenu } from "../shell/lab-menu";
import { picks, type PickItem } from "../shell/pick";
import { prepareSalty } from "../shell/salty/load";
import { SaltyPanel } from "../shell/salty/salty-panel";
import { LabSignIn, LeaveDialog, SaveNote } from "../shell/save-note";
import { preloadStage } from "../shell/stage/stage";
import { StartCard, type LabMode } from "../shell/start-card";
import { StepJump } from "../shell/step-jump";
import { useAttempt } from "../shell/use-attempt";
import { useFullScreen } from "../shell/use-full-screen";
import { useGraphics, useRadio } from "../shell/use-lab-settings";
import { useBodyModel } from "./body-model";
import { BodyCard, checkSays, LayersCard, MuscleCard, PracticalCard, PracticeCard, Show, stationLook, usePractice, type Mood } from "./cards";
import { BoneCard, BonesCard } from "./bone-cards";
import { CreditLine, CreditsDialog } from "./credits";
import { DissectionReport, DissectionReportDialog } from "./dissection-report";
import { Labels } from "./labels";
import { bestView, move as moveView, wholePicture, zoom } from "./sight";
import { Dissect, type Look } from "./table";

// The dissection table (docs/labs/dissection-lab.md) on the shared lab shell
// (docs/labs/unified-lab-ux.md): the same room, Salty, radio, Menu, start
// card, saving and hand-in as titration. One lab for each region of the body
// (lib/labs/dissection/labs.ts), all drawn and scored from that region's own
// layers (lib/labs/dissection/regions/). Guided is one region and ends with
// the lab practical; free play has them all and isn't scored.

const AT_TABLE: [number, number, number] = [TANK_AT.x - 0.045, 0.285, TANK_AT.z - PROJECTOR.z];
const CONTROLS: [string, string][] = [
  ["Drag, or arrow keys", "Look from any side, even underneath"],
  ["Scroll or pinch, or + and −", "Zoom in and out, toward the pointer"],
  ["Shift and drag, or two fingers", "Slide the picture"],
  ["Q and E", "Tip the view to the side"],
  ["0", "Back to the best view"],
  ["F", "Flip the body over"],
  ["Click or pull the gold handle, or N", "Peel back the next layer"],
  ["M", "Lay the last layer back"],
  ["Point at a part, or tap it", "Light it and see its name"],
  ["Click a muscle", "Look closer at it by itself"],
  ["Tab, then Enter", "Move between the parts, and use one"],
  ["L", "Labels on or off"],
  ["O", "Origin and insertion colors on or off"],
  ["D", "Dim the rest, on or off"],
  ["B", "Back to the whole body"],
  ["Enter", "Salty's next line (guided)"],
  ["?", "This list"],
];
/** With a set of bones, these stand in for the layers and muscles. */
const FOR_BONES: Record<string, [string, string] | null> = {
  "Click or pull the gold handle, or N": ["Click a bone", "Pick it up"],
  M: ["N, and M", "Pick up the next bone, and put it back"],
  "Click a muscle": ["Click a gold part", "Choose it, and read what’s there"],
  O: ["O", "Key parts in gold, on or off"],
  D: null,
};
/** Events saved at once; others within 10 seconds. */
const SAVE_AT_ONCE = new Set(["layer_opened", "bone_picked_up", "check_answered", "practice_finished", "practical_started"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE = "(max-width: 639px)";
const onPhone = (l: () => void) => { const q = window.matchMedia(PHONE); q.addEventListener("change", l); return () => q.removeEventListener("change", l); };
/** The whole body starts a step closer than the table's own view, but on a phone it needs the width. */
const startZoom = () => (window.matchMedia(PHONE).matches ? 1 : 0.74);
const SCORE_NOTE = "That didn't go through. Check your connection and try again.";

export default function DissectionLab({ labId, title, access, list: ofClass }: { labId: string; title: string; access: LabAccess; /** The class's bone list now. An attempt keeps the one it was started with. */ list: BoneList | null }) {
  const params = useSearchParams();
  const router = useRouter();
  const dev = access.devTools && params.get("dev") === "1";
  const modeParam = params.get("mode");
  const onlyMode: LabMode | null = modeParam === "guided" ? "guided" : modeParam === "free" ? "free_play" : null;
  const assignmentParam = params.get("assignment");
  const assignmentId = onlyMode === "guided" && assignmentParam && UUID.test(assignmentParam) ? assignmentParam : null;
  const startNew = useRef(params.get("new") === "1");
  const own = regionIdOf(labId);

  const onExit = useRef(() => {});
  const screen = useFullScreen(onExit);
  const { shell, labRef, immersive, fallback, ready, started, onReady } = screen;
  const { graphics, quality, choose: chooseGraphics, onDecline } = useGraphics(null, started, screen.enteredAt);
  const { channel, setChannel } = useRadio(immersive && started);
  useEffect(() => {
    preloadStage(quality);
    if (onlyMode !== "free_play") prepareSalty(quality, "plush");
    resetTurntable();
    emptyHands();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [mode, setMode] = useState<LabMode>(onlyMode ?? "guided");
  const guided = mode === "guided";
  const orbit = useRef<Orbit>({ yaw: 0, pitch: 0, zoom: 1 });
  const fpsRef = useRef<HTMLSpanElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [credits, setCredits] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmHandIn, setConfirmHandIn] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [ended, setEnded] = useState<{ score: Score | null } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);

  // ---------------------------------------------------------------- what's on the table
  // One of six skins, each as likely, for as long as the lab is open: also on the other body and in every region.
  // Drawn each time the lab is shown, not kept in state, which can outlive a visit. Only tests and a Preview can ask for one, and see which it is.
  const askedSkin = access.devTools ? askedTone(params.get("tone")) : null;
  useLayoutEffect(() => {
    const tone = askedSkin ?? drawTone();
    setSkin(tone);
    if (access.devTools) (window as { __labSkin?: number }).__labSkin = tone + 1;
  }, [askedSkin, access.devTools]);
  const [regionId, setRegionId] = useState(own);
  // The body that's chosen, and the one on the table: it changes once the chosen one has loaded.
  const [sex, setSex] = useState<Sex>("male");
  const [shown, setShown] = useState<Sex>("male");
  const [zoomed, setZoomed] = useState(false);
  const [visited, setVisited] = useState(false);
  const [list, setList] = useState<BoneList | null>(ofClass);
  const region = regionOn(shown, regionId, list), asks = stationsIn(region);
  const offered = guided ? [regionOn(shown, own, list)] : regionsOn(shown, list);
  // Only what's on the table is downloaded. Guided has one region, so it comes while the student reads the start card.
  const wantsRegion = guided || visited;
  const close = useBodyModel(wantsRegion ? region.file : null);
  const cadaver = useBodyModel(BODIES[shown].file);
  const nextClose = useBodyModel(wantsRegion ? regionOn(sex, regionId, list).file : null);
  const nextBody = useBodyModel(BODIES[sex].file);
  const [open, setOpen] = useState(0);
  if (sex !== shown && nextBody.model && (nextClose.model || !wantsRegion)) {
    setShown(sex);
    setOpen(0);
  }
  const failed = [close, cadaver, nextClose, nextBody].filter((m) => m.failed);

  const [alone, setAlone] = useState<string | null>(null);
  const [labels, setLabels] = useState(true);
  const [colors, setColors] = useState(false);
  const [through, setThrough] = useState(false);
  const [dim, setDim] = useState(true);
  const [flip, setFlip] = useState(false);
  const [far, setFar] = useState(false);
  const [pointed, setPointed] = useState<string | null>(null);
  /** For a set of bones: the one in the hand, and the part of it that's chosen. */
  const [bone, setBone] = useState<string | null>(null);
  const [part, setPart] = useState<string | null>(null);
  const [practicing, setPracticing] = useState(false);
  const [work, setWork] = useState<{ muscle: string; seq: number; on?: boolean } | null>(null);
  const plays = useRef(0);
  const play = useCallback((muscle: string, on = false) => {
    plays.current += 1;
    setWork({ muscle, seq: plays.current, on });
  }, []);

  // ---------------------------------------------------------------- the work: each region's layers and checks, and the practical
  const [work_, setRows] = useState<Record<string, LayerRow[]>>({});
  const rows = useMemo(() => work_[region.id] ?? parseRows([], region), [work_, region]);
  const most = rows.filter((r) => r.opened).length;
  const [attemptId, setAttemptId] = useState(() => crypto.randomUUID() as string);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [station, setStation] = useState<number | null>(null);
  const stations = useMemo(() => drawPractical(region, attemptId), [region, attemptId]);
  const inPractical = guided && station !== null && !ended;
  const [events, setEvents] = useState<LabEvent[]>([]);
  const over = useRef(false);
  useEffect(() => {
    over.current = ended !== null;
  });
  /** The log: numbered from 1 with no gaps (the server checks). Once it's handed in, it no longer changes. */
  const log = useCallback((type: string, detail: Record<string, unknown> = {}) => {
    if (over.current) return;
    const at = new Date().toISOString();
    setEvents((e) => [...e, { seq: (e.at(-1)?.seq ?? 0) + 1, at, type, detail }]);
  }, []);

  // ---------------------------------------------------------------- Salty (guided)
  const script = useMemo(() => dissectionGuide(regionOn("male", own, list)), [own, list]);
  const snap = useMemo<DissectionSnapshot>(() => ({ zoomed, most, station }), [zoomed, most, station]);
  const [salty] = useState(() => createGuideStore(script, snap));
  const { guide, said } = useSyncExternalStore(salty.subscribe, salty.getState, salty.getState);
  // Before the page is drawn, so the table and Salty never show different steps.
  useLayoutEffect(() => salty.observe(snap), [salty, snap]);
  const opened = openingSaid(script, guide);
  const inOpening = guided && opened < OPENING.length;
  const replying = guide.interjecting !== null;
  const now = currentTask(script, guide);
  const task = now ? resolve(now.label, snap) : null;
  const voice = useRef(0);
  const portraitSlot = useRef<HTMLButtonElement>(null);
  const [saltyVisible, setSaltyVisible] = useState(true);
  /** The task's own line, once it's been heard: it's put aside, so it doesn't cover the body. */
  const [heard, setHeard] = useState<string | null>(null);
  const waiting = !inOpening && !replying && heard !== null && heard === said?.text;
  const pickFocused = useSyncExternalStore(picks.subscribe, () => picks.getState().focused !== null, () => false);
  /** Free play has no Salty: what he'd say is on the card. */
  const [note, setNote] = useState<string | null>(null);
  const say = useCallback(
    (text: string, mood: Mood = "happy") => {
      if (!guided) return setNote(text);
      const up = salty.getState().guide.interjecting;
      salty.say([{ text, mood, gesture: mood === "excited" ? "cheer" : mood === "worried" ? "think" : "rest" }], up ? [up] : []);
    },
    [guided, salty],
  );

  const practiced = useCallback((right: number, asked: number) => log("practice_finished", { region: region.id, right, asked }), [log, region.id]);
  const practice = usePractice(region, say, play, practiced);
  const { stop: stopPractice } = practice;

  // ---------------------------------------------------------------- acting on the table
  const openTo = useCallback(
    (n: number) => {
      if (inPractical || n < 0 || n > region.layers.length) return;
      setWork(null);
      setPointed(null);
      setOpen(n);
      const layer = region.layers[n - 1];
      if (n > open && !rows[n - 1].opened) {
        setRows((w) => ({ ...w, [region.id]: rows.map((r, i) => (i === n - 1 ? { ...r, opened: true } : r)) }));
        log("layer_opened", { layer: layer.id });
      }
      // Guided, the first time, Salty's script says it.
      if (n > open && (!guided || rows[n - 1].opened)) say(layer.says, n === region.layers.length ? "excited" : "happy");
    },
    [inPractical, region, open, rows, guided, log, say],
  );
  const putBack = useCallback(() => {
    setBone(null);
    setPart(null);
    setPointed(null);
  }, []);
  const pickUp = useCallback(
    (id: string) => {
      const n = rows.findIndex((r) => r.layer === id);
      if (inPractical || ended || n < 0) return;
      setBone(id);
      setPart(null);
      setPointed(null);
      setFlip(false);
      setColors(true);
      if (guided) setNote(null);
      if (rows[n].opened) return;
      setRows((w) => ({ ...w, [region.id]: rows.map((r, i) => (i === n ? { ...r, opened: true } : r)) }));
      log("bone_picked_up", { bone: id });
    },
    [inPractical, ended, rows, guided, region.id, log],
  );
  const answerCheck = useCallback(
    (layerId: string, choice: string) => {
      const check = stepsOf(region).find((l) => l.id === layerId)?.check, row = rows.find((r) => r.layer === layerId);
      if (!check || !row || ended || row.gave.length >= TRIES || row.gave.includes(check.choices[0])) return;
      const [text, mood] = checkSays(check, row.gave, choice);
      setRows((w) => ({ ...w, [region.id]: rows.map((r) => (r === row ? { ...r, gave: [...r.gave, choice] } : r)) }));
      log("check_answered", { layer: layerId, choice, right: choice === check.choices[0] });
      say(text, mood);
    },
    [region, rows, ended, log, say],
  );
  const settle = () => {
    setPointed(null);
    setWork(null);
    setAlone(null);
    putBack();
    setPracticing(false);
    stopPractice();
    picks.focus(null);
  };
  const goTo = (id: string) => {
    if (inPractical) return;
    if (!offered.some((r) => r.id === id)) return say(`That’s another part. Today’s lab is ${lower(region.name)}.`, "worried");
    const same = id === region.id;
    // Going in ends Salty's opening.
    if (inOpening) salty.resume({ zoomed: true, most, station }, OPENING.length);
    settle();
    if (!same) {
      setRegionId(id);
      setOpen(0);
    }
    setVisited(true);
    setFlip(false);
    bestView();
    Object.assign(orbit.current, { yaw: 0, pitch: 0 });
    setZoomed(true);
    if (!guided) setNote(same && open ? "Your layers are how you left them." : regionOn(shown, id, list).hello);
  };
  const wholeBody = () => {
    if (inPractical) return;
    settle();
    wholePicture();
    setZoomed(false);
    setNote(null);
  };
  const chooseBody = (s: Sex) => {
    if (s === sex) return;
    setSex(s);
    setPointed(null);
    log("body_chosen", { body: s });
  };
  const lookAt = useCallback((muscle: string) => {
    setWork(null);
    setPointed(null);
    setAlone(muscle);
    setColors(true);
  }, []);
  const startPractical = () => {
    settle();
    setStation(0);
    setFlip(false);
    bestView();
    log("practical_started");
  };
  const goToStation = (n: number) => {
    setPointed(null);
    setStation(Math.max(0, Math.min(asks, n)));
  };
  const answerStation = useCallback((id: string, answer: string) => !ended && setAnswers((a) => ({ ...a, [id]: answer })), [ended]);

  const at = inPractical ? stations[station] : undefined;
  const given = at && answers[at.id];
  const look = useMemo<Look>(
    () => {
      const rest: Look = region.set ? { view: "skeleton" } : { view: "layers" };
      if (region.set && !at && !practicing && bone) return { view: "bone", bone, parts: colors, lit: part, names: true };
      return at ? stationLook(region, at, given) : practicing ? (practice.look ?? rest) : alone ? { view: "alone", muscle: alone, ends: colors, through } : rest;
    },
    [at, given, region, practicing, practice.look, alone, colors, through, bone, part],
  );
  /** Names and colors would give a question's answer away: off until it's answered, and all through the practical. */
  const quiet = inPractical || (practicing && !!practice.ask && !practice.done);
  /** The layer, or the muscle, that's looked at now; and whether it's on the body's back. */
  const shownMuscle = at ? (at.skill === "name" || at.skill === "action" ? at.muscle : null) : alone ?? (practicing && practice.ask && practice.ask.skill !== "origin" && practice.ask.skill !== "insertion" ? practice.ask.muscle : null);
  const facing = shownMuscle ? region.layers.find((l) => l.muscle === shownMuscle) : at || (practicing && practice.ask) ? undefined : region.layers[Math.min(open, region.layers.length - 1)];
  const onBack = facing?.turn === 180;
  const turnOver = useCallback(() => {
    setPointed(null);
    setFlip((v) => !v);
  }, []);
  /** The view moves only when asked: here, to the best side of the layer, turning the body over if it's on the back. */
  const best = useCallback(() => {
    setFlip(zoomed && onBack);
    bestView();
    if (!zoomed) {
      wholePicture();
      Object.assign(orbit.current, { yaw: 0, pitch: 0, zoom: startZoom() });
    }
  }, [zoomed, onBack]);
  const asked = `${practicing} ${practice.at} ${station}`;
  const [seen, setSeen] = useState(asked);
  if (seen !== asked) {
    setSeen(asked);
    setPointed(null);
  }

  // ---------------------------------------------------------------- saving and resuming
  const saver = useAttempt({ me: access.me, saves: access.saves && !access.preview, events, atOnce: SAVE_AT_ONCE });
  const { syncRef, note: saveNote, status: syncStatus, connecting, scoring, handInError, setHandInError } = saver;
  useEffect(() => {
    onExit.current = () => void syncRef.current?.saveOnLeave();
  });
  const syncNow = useRef<SyncSnapshot | null>(null);
  const saidOpening = useRef(0);
  useEffect(() => {
    saidOpening.current = opened;
    const resume: ResumeState = { v: 1, sex, zoomed, open: Math.min(open, most), most, station, of: stepsOf(region).length, asks };
    syncNow.current = { events, trials: rows, answers, resume };
  });
  useEffect(() => {
    syncRef.current?.changed();
  }, [syncRef, sex, zoomed, open, station, answers, rows]);

  const clearTable = () => {
    settle();
    setFlip(false);
    setLabels(true);
    setColors(false);
    setThrough(false);
    setDim(true);
    setNote(null);
    setHeard(null);
    setEnded(null);
    setReportOpen(false);
    wholePicture();
    Object.assign(orbit.current, { yaw: 0, pitch: 0, zoom: startZoom() });
  };
  /** A run that isn't saved (Preview, or a server that can't be reached): everything fresh. */
  const startLocal = (chosen: LabMode) => {
    clearTable();
    setMode(chosen);
    setRegionId(own);
    setAttemptId(crypto.randomUUID());
    setRows({});
    setAnswers({});
    setEvents([]);
    setOpen(0);
    setStation(null);
    setZoomed(false);
    setVisited(false);
    setResumed(false);
    salty.resume({ zoomed: false, most: 0, station: null }, 0);
  };
  /** A saved attempt from the server, as it was left. */
  const applySaved = (saved: SavedDissection) => {
    clearTable();
    const count = saved.rows.filter((r) => r.opened).length, r = saved.resume, begun = saved.events.length > 0, mine = regionOn("male", own, saved.list);
    setList(saved.list);
    // The practical is only there once every layer is open.
    const where = r && r.station !== null && count >= stepsOf(mine).length ? Math.min(r.station, stationsIn(mine)) : null;
    const inside = where !== null || (r?.zoomed ?? false);
    setMode("guided");
    setRegionId(own);
    setAttemptId(saved.attemptId);
    setRows({ [own]: saved.rows });
    setAnswers(saved.answers);
    setEvents(saved.events);
    setOpen(Math.min(r?.open ?? 0, count));
    setStation(where);
    setZoomed(inside);
    if (r) {
      setSex(r.sex);
      setShown(r.sex);
    }
    salty.resume({ zoomed: inside, most: count, station: where }, begun ? OPENING.length : 0);
    if (begun) salty.say([WELCOME_BACK]);
    setHandInError(null);
    setResumed(begun);
    saver.connect(saved, () => syncNow.current!);
  };
  const begin = (chosen: LabMode, fresh: boolean) => saver.begin((me) => startDissection(labId, fresh, assignmentId, me), applySaved, () => startLocal(chosen));
  const enterLab = async (chosen: LabMode) => {
    const fresh = chosen !== mode || events.length === 0 || ended !== null;
    // Full screen first: the browser allows it only straight after the click.
    await screen.enter();
    if (saver.saving && (fresh || !syncRef.current)) {
      const abandon = startNew.current;
      startNew.current = false;
      await begin(chosen, abandon);
    } else if (fresh) startLocal(chosen);
  };
  const leaveLab = () => {
    void syncRef.current?.saveOnLeave();
    picks.focus(null);
    if (onlyMode) router.push(labPageHref(labId, assignmentId));
    setConfirmLeave(false);
    setReportOpen(false);
    screen.exit();
  };

  // ---------------------------------------------------------------- the end
  const trimmed = () => Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  const record: DissectionRecord = { attemptId, rows, answers, events };
  const finish = (score: Score | null) => {
    setConfirmHandIn(false);
    setEnded({ score });
    setReportOpen(true);
  };
  const handIn = async () => {
    if (ended || scoring) return;
    const final = trimmed();
    setAnswers(final);
    // Not saved (Preview): scored here, with the same module.
    if (!syncRef.current) return finish(guided ? scoreAttempt({ ...record, answers: final }, region) : null);
    const r = await saver.handIn(
      (sync): DissectionHandIn => ({ attemptId, revision: sync.revision, tabId: sync.tabId, events: events.filter((e) => e.seq > sync.lastSeq), trials: rows, answers: final }),
      (input) => handInDissection(labId, input as DissectionHandIn),
      (id) => getDissection(labId, id),
    );
    if (!r) return;
    if (!("attempt" in r) || r.attempt.status !== "handed_in" || !r.score) return setHandInError(SCORE_NOTE);
    // What was handed in is what's scored: an earlier try from this page, if its reply was lost.
    setRows({ [own]: r.attempt.rows });
    setAnswers(r.attempt.answers);
    setEvents(r.attempt.events);
    finish(r.score);
  };

  // ---------------------------------------------------------------- jump to a step (test panel; never in a saved run)
  const stepNames = script.steps.slice(1).map((s) => (s.task ? resolve(s.task.label, { zoomed: true, most: 0, station: null }) : s.id));
  const jump = (index: number) => {
    const all = stepsOf(region).length, count = Math.max(0, Math.min(all, index - 1)), next = index - 1 - all;
    settle();
    setRows({ [region.id]: rows.map((r, i) => ({ ...r, opened: i < count })) });
    setOpen(region.set ? 0 : count);
    const to = next <= 0 ? null : next === 1 ? 0 : asks;
    setStation(to);
    setZoomed(index > 0);
    bestView();
    salty.resume({ zoomed: index > 0, most: count, station: to }, OPENING.length);
  };
  useEffect(() => {
    if (!dev) return;
    Object.assign(window, { __labState: () => ({ region: region.id, sex: shown, zoomed, open, bone, part, rows, station, stations, answers, events, attemptId }) });
  }, [dev, region.id, shown, zoomed, open, bone, part, rows, station, stations, answers, events, attemptId]);

  // ---------------------------------------------------------------- what a click or Enter does (shell/pick.tsx)
  const layersUp = !inPractical && !practicing && !alone && !ended;
  const next = region.layers[open];
  const usable = (id: string) => (region.set ? (bone ? setPart((p) => (p === id ? null : id)) : pickUp(id)) : lookAt(region.layers.find((l) => l.id === id)!.muscle!));
  const nextBone = region.set?.find((b) => b.id !== bone && !rows.find((r) => r.layer === b.id)?.opened);
  useEffect(() => {
    const items: Record<string, PickItem> = {};
    if (!zoomed && !ended) for (const r of offered) items[`region-${r.id}`] = { label: `Go in: ${lower(r.name)}`, activate: () => goTo(r.id) };
    if (zoomed && layersUp && next) items.peel = { label: `Peel back: ${lower(next.name)}`, activate: () => openTo(open + 1) };
    if (guided && !ended) items.salty = { label: "Ask Salty to say that again", activate: () => salty.replay() };
    picks.setItems(items);
  });
  useEffect(() => () => picks.focus(null), []);

  // ---------------------------------------------------------------- keys
  const dialogUp = helpOpen || credits || confirmLeave || confirmHandIn || reportOpen;
  const onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest("input, select, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
    if (t.closest("button, a") && (e.key === " " || e.key === "Enter" || e.key === "Tab")) return;
    if (e.key === "Escape") {
      setHelpOpen(false);
      setCredits(false);
      setConfirmLeave(false);
      setConfirmHandIn(false);
      return;
    }
    if (dialogUp && e.key !== "?") return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === "Tab") {
      // The things to use first, then the parts that can be seen, each with its name.
      const used = picks.tabbable(), parts = zoomed && layersUp ? inSight(region, open, bone) : [], list = [...used, ...parts];
      const focused = picks.getState().focused, was = focused ? used.indexOf(focused) : pointed ? used.length + parts.indexOf(pointed) : e.shiftKey ? list.length : -1;
      const to = list[was + (e.shiftKey ? -1 : 1)];
      if (t === labRef.current && to !== undefined) {
        e.preventDefault();
        const isPart = !used.includes(to);
        picks.focus(isPart ? null : to);
        setPointed(isPart ? to : null);
      } else {
        picks.focus(null);
        setPointed(null);
      }
      return;
    }
    if (key === "Enter") {
      const focused = picks.getState().focused;
      const can = layersUp && pointed && (region.set || region.layers.find((l) => l.id === pointed)?.muscle);
      if (focused || can) {
        e.preventDefault();
        if (focused) picks.activate(focused);
        else usable(pointed!);
      }
      return;
    }
    if (key === "?") {
      e.preventDefault();
      return setHelpOpen((o) => !o);
    }
    const free = !inPractical && !practicing;
    if (key === "b") return zoomed ? wholeBody() : undefined;
    if (key === "f") return turnOver();
    if (key === "0") return best();
    if (key === "l") return free ? setLabels((v) => !v) : undefined;
    if (key === "o") return free ? setColors((v) => !v) : undefined;
    if (key === "d") return free && zoomed ? setDim((v) => !v) : undefined;
    if (region.set && zoomed && layersUp && key === "n") return nextBone && !inOpening ? pickUp(nextBone.id) : undefined;
    if (region.set && key === "m") return zoomed && layersUp && bone ? putBack() : undefined;
    if (key === "n") return zoomed && layersUp && next && !inOpening ? openTo(open + 1) : undefined;
    if (key === "m") return zoomed && layersUp && open ? openTo(open - 1) : undefined;
    if (/^[+=-]$/.test(key)) {
      const phone = window.matchMedia(PHONE).matches;
      return zoom(key === "-" ? 1.25 : 0.8, phone ? 0 : -0.2, phone ? 0.42 : 0);
    }
    const by = ({ ArrowLeft: [-0.16, 0], ArrowRight: [0.16, 0], ArrowUp: [0, -0.16], ArrowDown: [0, 0.16], q: [0, 0, 0.16], e: [0, 0, -0.16] } as Record<string, [number, number, number?]>)[key];
    if (!by) return;
    e.preventDefault();
    if (zoomed) return moveView(...by);
    const o = orbit.current;
    Object.assign(o, clampOrbit(hologramLimits("viewer"), { ...o, yaw: o.yaw - by[0] / 2 - (by[2] ?? 0), pitch: o.pitch - by[1] * 0.4 }));
  };
  const keys = useRef(onKeyDown);
  useEffect(() => {
    keys.current = onKeyDown;
  });
  useEffect(() => {
    if (!immersive || !started) return;
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [immersive, started]);

  // ---------------------------------------------------------------- what's on screen
  const phone = useSyncExternalStore(onPhone, () => window.matchMedia(PHONE).matches, () => false);
  // How far off the camera stands, when a narrow window becomes a wide one or the other way round.
  useEffect(() => { orbit.current.zoom = startZoom(); }, [phone]);
  const live = started && !ended;
  const dots: TrialDot[] = [
    ...stepsOf(region).map((l, i): TrialDot => ({ label: String(i + 1), state: i < most ? "done" : i === most ? "current" : "todo" })),
    { label: "P", state: station === null ? (most >= stepsOf(region).length ? "current" : "todo") : station >= asks ? "done" : "current" },
  ];
  const focusLab = () => labRef.current?.focus({ preventScroll: true });
  const stepJump = <StepJump steps={stepNames} currentStep={guide.step ? guide.step - 1 : null} onJump={jump} />;
  const viewButtons = (
    <div className="pointer-events-auto flex gap-2" role="group" aria-label="The view" data-testid="view-buttons">
      <button type="button" title="Press F" className={`${secondaryButtonClass} shadow-lg max-sm:px-2.5 max-sm:text-sm`} onClick={turnOver}>
        {look.view === "bone" ? "Turn it over" : "Flip the body"}
      </button>
      {zoomed && (
        <button type="button" title="Press 0" className={`${secondaryButtonClass} shadow-lg max-sm:px-2.5 max-sm:text-sm`} onClick={best}>
          Best view
        </button>
      )}
    </div>
  );
  const checks = { gave: (l: string) => rows.find((r) => r.layer === l)?.gave ?? [], answer: answerCheck };
  const pointedName = pointed && !quiet ? nameOf(region, pointed) : null;

  return (
    <div ref={shell} className={immersive ? `${fallback ? "fixed inset-0 z-[100]" : "h-full w-full"} isolate lab-scene lab-holo bg-slate-900` : "flex min-h-0 flex-1 flex-col"} data-testid="lab-shell">
      {!immersive ? (
        <StartCard title={title} briefing={dissectionBriefing(regionOn("male", own, list))} onlyMode={onlyMode} freeHint="Any region, in any order" backHref={labPageHref(labId, assignmentId)} onEnter={(m) => void enterLab(m)} />
      ) : (
        <div
          ref={labRef}
          className="relative h-full w-full overflow-hidden outline-none"
          role="application"
          aria-label={`The dissection table. ${zoomed ? `Looking at ${lower(region.name)}, ${region.set ? `${most} of ${region.set.length} bones picked up` : `${open} of ${region.layers.length} layers open`}.` : "The whole body is on the table."} Tab moves between the things you can use, Enter uses one; press ? for all the controls.`}
          tabIndex={0}
          onPointerDown={(e) => {
            picks.focus(null);
            if (e.target instanceof HTMLCanvasElement) focusLab();
          }}
          data-testid="lab-3d"
        >
          <div className="absolute inset-0" data-testid="dissection-lab">
            <HologramCanvas
              view="viewer"
              quality={quality}
              onDecline={onDecline}
              fpsRef={fpsRef}
              onReady={onReady}
              orbit={orbit}
              mark={null}
              targets={NO_TARGETS}
              salty={
                guided
                  ? { furStyle: "plush", mood: said?.line.mood ?? "happy", gesture: said?.line.gesture ?? "rest", at: null, speaking: replying || inOpening, lineKey: said?.seq ?? 0, watch: null, voice, slot: portraitSlot, onVisible: setSaltyVisible, keepClear: null }
                  : null
              }
            >
              <HologramTable on={false} pickId="table" live={hands.live}>
                {cadaver.model && (
                  <Dissect
                    key={region.file}
                    at={AT_TABLE}
                    model={close.model}
                    body={cadaver.model}
                    person={BODIES[shown]}
                    region={region}
                    regions={offered}
                    onRegion={goTo}
                    look={look}
                    zoomed={zoomed}
                    open={open}
                    onOpen={openTo}
                    work={work}
                    flip={flip}
                    dim={dim}
                    labels={labels && !quiet}
                    colors={colors && !quiet}
                    pointed={pointed}
                    onPoint={setPointed}
                    naming={!quiet}
                    onFar={setFar}
                    onPick={(id) => {
                      const m = region.layers.find((l) => l.id === id)?.muscle;
                      if ((m || region.set) && !ended && layersUp) usable(id);
                    }}
                    onPlace={at ? (id) => answerStation(at.id, id) : practice.placed}
                  />
                )}
              </HologramTable>
            </HologramCanvas>
          </div>
          <style>{NUDGE_CSS + HOLO_CSS}</style>
          {started && <Labels clear="[data-testid=live-controls]" />}
          <p className="sr-only" role="status" data-testid="pointed">{pointedName}</p>
          {zoomed && !inPractical && started && <BackToBench label="Whole body" onClick={wholeBody} next={false} />}
          <div className="absolute top-3 right-3 z-40 flex gap-2">
            {started && <SaveNote note={saveNote} status={syncStatus} onSignIn={saver.signIn.ask} />}
            {ended && !reportOpen && (
              <button type="button" onClick={() => setReportOpen(true)} className={primaryButtonClass} data-testid="open-report">
                {guided ? "Your report" : "Your results"}
              </button>
            )}
            <LabMenu
              graphics={graphics}
              quality={quality}
              onGraphics={chooseGraphics}
              channel={channel}
              onChannel={setChannel}
              items={(shut) => (
                <>
                  {!guided && (
                    <button type="button" onClick={() => { shut(); if (ended) setReportOpen(true); else setConfirmHandIn(true); }} className={`${secondaryButtonClass} w-full`} data-testid="finish-free-play">
                      {ended ? "Your results" : "Finish free play"}
                    </button>
                  )}
                  <CreditLine onMore={() => { shut(); setCredits(true); }} />
                </>
              )}
              onControls={() => setHelpOpen(true)}
              onLeave={() => setConfirmLeave(true)}
            />
          </div>

          {started && failed.length > 0 && (
            <div role="alert" className="absolute inset-x-4 top-32 z-40 mx-auto max-w-md rounded-xl bg-[#3a1517] p-4 text-[#ffd9d5]" data-testid="model-failed">
              <p>The 3D model didn’t load. Check your connection, then try again. Your work is safe.</p>
              <button type="button" className={`${secondaryButtonClass} mt-3`} onClick={() => failed.forEach((m) => m.again())}>Try again</button>
            </div>
          )}

          {live && !inOpening && (
            <section aria-label="What you’re doing" data-testid="live-controls" className="absolute z-30 overflow-auto rounded-2xl bg-[#0b1a28]/95 p-4 text-[#dff1f8] shadow-xl ring-1 ring-[#24516c] max-sm:inset-x-2 max-sm:bottom-2 max-sm:h-[36%] sm:top-20 sm:right-3 sm:max-h-[calc(100%-6rem)] sm:w-[340px]">
              {!guided && note && <p role="status" className="mb-3 rounded-lg bg-[#12293c] px-3 py-2 text-[15px] leading-snug" data-testid="card-note">{note}</p>}
              {inPractical ? (
                <PracticalCard region={region} stations={stations} at={station} answers={answers} onAnswer={answerStation} onGo={goToStation} onHandIn={() => setConfirmHandIn(true)} far={far && (look.view === "alone" || look.view === "bone")} onShow={best} />
              ) : !zoomed ? (
                <BodyCard regions={offered} onRegion={goTo} sex={sex} shown={shown} onSex={chooseBody} />
              ) : !close.model ? (
                <p role="status">{close.failed ? "The model didn’t load." : "Loading the model…"}</p>
              ) : (
                <div className="flex flex-col">
                  {!practicing && (
                    <Show labels={labels} onLabels={() => setLabels((v) => !v)} colors={colors} onColors={() => setColors((v) => !v)} bones={region.set && (region.set.find((b) => b.id === bone)?.parts.length ? "one" : "all")} {...(region.set ? {} : alone ? { through, onThrough: () => setThrough((v) => !v) } : { dim, onDim: () => setDim((v) => !v) })} />
                  )}
                  {practicing ? (
                    <PracticeCard region={region} p={practice} far={far && look.view !== "places"} onShow={best} onBack={() => { setPracticing(false); setWork(null); }} />
                  ) : alone ? (
                    <MuscleCard m={region.muscles.find((m) => m.id === alone)!} working={!!work} onWork={() => (work ? setWork(null) : play(alone, true))} onBack={() => { setAlone(null); setWork(null); }} />
                  ) : region.set ? (
                    bone ? (
                      <BoneCard
                        bone={region.set.find((b) => b.id === bone)!}
                        part={part}
                        onPart={setPart}
                        onBack={putBack}
                        checks={checks}
                        far={far}
                        onShow={best}
                        next={nextBone ? { name: nextBone.name, go: () => pickUp(nextBone.id) } : null}
                      />
                    ) : (
                      <BonesCard
                        region={region}
                        picked={(id) => rows.find((r) => r.layer === id)?.opened ?? false}
                        onPick={pickUp}
                        onPractice={() => setPracticing(true)}
                        onBody={wholeBody}
                        checks={checks}
                        ready={guided && most >= region.set.length ? { onStart: startPractical } : null}
                      />
                    )
                  ) : (
                    <LayersCard
                      region={region}
                      open={open}
                      onOpen={openTo}
                      onLook={lookAt}
                      onPractice={() => setPracticing(true)}
                      onBody={wholeBody}
                      checks={checks}
                      far={far}
                      onShow={best}
                      ready={guided && most >= region.layers.length ? { onStart: startPractical } : null}
                    />
                  )}
                </div>
              )}
            </section>
          )}

          {dev && live && guided && !saver.saving && (
            <section aria-label="Test panel" data-testid="dev-panel" className="absolute top-28 left-3 z-30 w-96 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm max-sm:top-44 max-sm:z-40 max-sm:w-auto max-sm:max-w-[calc(100%-1.5rem)]">
              {phone ? (
                // Folded away on a phone, where it would cover the body and its buttons.
                <details>
                  <summary className="cursor-pointer font-medium">Jump to step</summary>
                  <div className="mt-2">{stepJump}</div>
                </details>
              ) : stepJump}
            </section>
          )}
          <span ref={fpsRef} className="hidden" data-testid="dev-fps" />

          {helpOpen && <ControlsDialog controls={region.set ? CONTROLS.flatMap((c) => (c[0] in FOR_BONES ? (FOR_BONES[c[0]] ? [FOR_BONES[c[0]]!] : []) : [c])) : CONTROLS} onClose={() => setHelpOpen(false)} />}
          {credits && <CreditsDialog regions={offered} onClose={() => setCredits(false)} />}
          <LabSignIn signIn={saver.signIn} />
          {confirmLeave && <LeaveDialog note={saveNote} status={syncStatus} ended={ended !== null} onOpen={saver.beforeLeaving} onStay={() => setConfirmLeave(false)} onLeave={leaveLab} />}
          {confirmHandIn &&
            (guided ? (
              <HandInDialog work="answers" busy={scoring} error={handInError} onStay={() => setConfirmHandIn(false)} onHandIn={() => void handIn()} />
            ) : (
              <LabDialog title="Finish free play?" onClose={() => setConfirmHandIn(false)} testId="finish-confirm" closeLabel="Keep going">
                <p className="text-sm text-slate-700">You&apos;ll see what you opened and picked up. Free play isn&apos;t scored.</p>
                <div className="mt-4 flex justify-end">
                  <button type="button" onClick={() => void handIn()} className={primaryButtonClass} data-testid="finish-yes">Finish</button>
                </div>
              </LabDialog>
            ))}
          {!started && <LabLoading ready={ready && !connecting && !!cadaver.model} guided={guided} onStart={screen.start} resumed={resumed} onStartNew={() => void begin(mode, true)} />}
          {!started && cadaver.failed && (
            <div role="alert" className="absolute inset-x-4 top-6 z-[60] mx-auto max-w-md rounded-xl bg-[#3a1517] p-4 text-[#ffd9d5]">
              <p>The 3D model didn’t load. Check your connection, then try again.</p>
              <button type="button" className={`${secondaryButtonClass} mt-3`} onClick={cadaver.again}>Try again</button>
            </div>
          )}
          {live && guided && !inOpening && <ObjectiveTracker stage={station !== null ? "Lab practical" : region.set ? "Bones" : region.name} dots={dots} dotsAre={region.set ? "Bones, then the practical" : "Layers, then the practical"} task={task} />}
          {live && phone && <div className="absolute top-30 right-3 z-30">{viewButtons}</div>}
          {live && (
            // Beside the card on a computer, above it on a phone.
            <div className="pointer-events-none absolute inset-y-0 right-0 left-0 max-sm:bottom-[36%] sm:right-[352px]">
              <BottomDock
                salty={
                  guided ? (
                    <SaltyPanel
                      text={waiting ? null : (said?.text ?? null)}
                      lastText={said?.text ?? null}
                      seq={said?.seq ?? 0}
                      task={task}
                      portrait={!saltyVisible || zoomed}
                      finished={false}
                      onNext={() => (inOpening || replying ? salty.next() : setHeard(said?.text ?? null))}
                      onReplay={() => {
                        setHeard(null);
                        salty.replay();
                      }}
                      enterTaken={pickFocused || pointed !== null}
                      onKeysBack={() => {
                        picks.focus(null);
                        setPointed(null);
                        focusLab();
                      }}
                      voice={voice}
                      slot={portraitSlot}
                    />
                  ) : (
                    <p className="pointer-events-none inline-block max-w-56 rounded-md bg-white/80 px-2 py-1 text-xs text-slate-600 max-sm:hidden">Click a part to go in · drag to look around · press ? for all the controls</p>
                  )
                }
                controls={phone ? null : viewButtons}
                handIn={null}
              />
            </div>
          )}
          {ended && reportOpen && started && (
            <DissectionReportDialog
              title={guided ? "Your lab report" : "Your free play results"}
              onClose={() => {
                setReportOpen(false);
                focusLab();
              }}
              onLeave={leaveLab}
            >
              {ended.score ? (
                <DissectionReport score={ended.score} record={record} region={region} />
              ) : (
                <div className="mt-3 text-sm text-slate-700" data-testid="free-results">
                  <p>Free play isn&apos;t scored.</p>
                  <ul className="mt-2 space-y-1">
                    {regionsOn(shown, list).map((r) => (
                      <li key={r.id}>
                        <b>{r.name}:</b> {(work_[r.id] ?? []).filter((x) => x.opened).length} of {stepsOf(r).length} {r.set ? "bones picked up" : "layers opened"}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </DissectionReportDialog>
          )}
        </div>
      )}
    </div>
  );
}
const NO_TARGETS = {};
