"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CHANNELS, LabRadio, isChannel, warmSound, type ChannelId } from "./radio/radio";
import { graphicsSpeed, tooSlowForMedium } from "./stage/speed-check";
import { initialQuality, rememberAuto, stepDown, type GraphicsSetting, type Quality } from "./stage/quality";

// The student's settings, the same in every lab and remembered between
// labs: graphics and the radio.

/**
 * Graphics: Auto (starts from the device, steps down if frames are slow)
 * or a fixed level (remembered). `forced` (the test tools' ?quality=) wins.
 * The step-down ignores the loading stutter: before Start the stage only
 * asks once everything has settled (lab-loading.tsx), and it never happens in
 * the first 6 seconds after (`since` is when the student came in).
 * `brightRoom`: the lab is in the bright room, much more work to draw than the
 * hologram table. Auto then tests the graphics' speed while the student reads
 * the start card, and doesn't open on a level that's sure to be too slow.
 */
export function useGraphics(forced: Quality | null, started: boolean, since: React.RefObject<number>, brightRoom = false) {
  const [graphics, setGraphics] = useState<GraphicsSetting>(() => {
    const saved = typeof window === "undefined" ? null : window.localStorage.getItem("lab.graphics");
    return saved === "high" || saved === "medium" || saved === "low" ? saved : "auto";
  });
  const [autoQuality, setAutoQuality] = useState<Quality>(() => initialQuality());
  const quality: Quality = forced ?? (graphics === "auto" ? autoQuality : graphics);
  useEffect(() => {
    window.localStorage.setItem("lab.graphics", graphics);
  }, [graphics]);
  const guess = brightRoom && !forced && graphics === "auto" && autoQuality !== "low" && !started;
  const settled = useRef(false);
  useEffect(() => {
    if (!guess || settled.current) return;
    let here = true;
    void graphicsSpeed().then((ms) => {
      if (!here) return;
      settled.current = true;
      // Not remembered: it's a guess, and quick to make again.
      if (tooSlowForMedium(ms) && since.current === 0) setAutoQuality("low");
    });
    return () => {
      here = false;
    };
  }, [guess, since]);
  const choose = (v: GraphicsSetting) => {
    setGraphics(v);
    if (v === "auto") {
      rememberAuto(null);
      setAutoQuality(initialQuality());
    }
  };
  const onDecline = useCallback(() => {
    if (forced || graphics !== "auto") return;
    if (started && performance.now() - since.current < 6000) return;
    setAutoQuality(stepDown(quality));
    rememberAuto(stepDown(quality));
  }, [forced, graphics, started, since, quality]);
  return { graphics, quality, choose, onDecline };
}

/**
 * The radio: the student's channel is remembered for future labs. It plays
 * only while `playing` (in the lab, from Start), and stops when they leave.
 */
export function useRadio(playing: boolean) {
  const [channel, setChannel] = useState<ChannelId>(() => {
    if (typeof window === "undefined") return "lab-mix";
    const saved = window.localStorage.getItem("lab.radio");
    if (isChannel(saved)) return saved;
    // Before the radio there was an on/off switch.
    return window.localStorage.getItem("lab.sound") === "off" ? "off" : "lab-mix";
  });
  const [radio] = useState(() => new LabRadio());
  useEffect(() => {
    window.localStorage.setItem("lab.radio", channel);
  }, [channel]);
  const silent = channel === "off";
  useEffect(() => {
    if (!silent) warmSound();
  }, [silent]);
  useEffect(() => {
    if (playing) radio.tune(channel);
    else radio.stop();
  }, [radio, channel, playing]);
  useEffect(() => () => radio.close(), [radio]);
  const channelName = CHANNELS.find((c) => c.id === channel)?.name ?? "Off";
  /** The radio on the bench, clicked: the next channel. Returns the note to show. */
  const nextChannel = () => {
    const i = CHANNELS.findIndex((c) => c.id === channel);
    const next = CHANNELS[(i + 1) % CHANNELS.length];
    setChannel(next.id);
    return next.id === "off" ? "Radio off" : `📻 ${next.name}: ${next.style.toLowerCase()}`;
  };
  return { channel, setChannel, channelName, nextChannel };
}
