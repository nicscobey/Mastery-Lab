"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Full screen, loading and starting, the same in every lab: the lab only
 * runs in full screen (or a full-window fallback where the browser won't
 * allow it). It's drawn, hidden under the loading card, until it's
 * `ready`; then the student starts. Leaving full screen (Esc) leaves the lab:
 * `onExit` runs first (save, stop what's moving); the lab sets it.
 */
export function useFullScreen(onExit: React.RefObject<() => void>) {
  const shell = useRef<HTMLDivElement>(null);
  const labRef = useRef<HTMLDivElement>(null);
  const enteredAt = useRef(0);
  const [immersive, setImmersive] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const start = () => {
    setStarted(true);
    enteredAt.current = performance.now();
    labRef.current?.focus();
  };
  useEffect(() => {
    const onChange = () => {
      const inside = document.fullscreenElement === shell.current;
      if (inside) enteredAt.current = performance.now();
      setImmersive(inside);
      if (!inside) {
        onExit.current();
        setReady(false);
        setStarted(false);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [onExit]);
  const enter = async () => {
    const el = shell.current;
    if (el && document.fullscreenEnabled) {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // fall through to the full-window fallback
      }
    }
    enteredAt.current = performance.now();
    setFallback(true);
    setImmersive(true);
  };
  /** Out of full screen and back to the start card (the lab has already saved and stopped). */
  const exit = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    setFallback(false);
    setImmersive(false);
    setReady(false);
    setStarted(false);
  };
  return { shell, labRef, enteredAt, immersive, fallback, ready, started, onReady, start, enter, exit };
}
