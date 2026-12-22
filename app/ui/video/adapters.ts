"use client";

// One small interface over the three players a unit video can use
// (docs/unit-videos-design.md): YouTube's IFrame API, Vimeo's Player SDK, and
// an HTML5 <video> for .mp4/.webm links. Their scripts load only here, so
// only on pages that show a video. STEMwise draws its own controls, so the
// players' own are hidden where the provider allows it.

export type AdapterEvents = {
  onReady: (duration: number | null) => void;
  onPlayingChange: (playing: boolean) => void;
  onEnded: () => void;
  onError: (message: string) => void;
};

export interface PlayerAdapter {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  /** The last known time (seconds). */
  time(): number;
  duration(): number | null;
  playing(): boolean;
  setRate(rate: number): void;
  /** Whether captions could be switched (false: the video has none we can control). */
  setCaptions(on: boolean): boolean;
  destroy(): void;
}

export const UNAVAILABLE = "This video isn't available. Your teacher has been told.";

const scripts = new Map<string, Promise<void>>();

function loadScript(src: string, ready?: (resolve: () => void) => void): Promise<void> {
  const known = scripts.get(src);
  if (known) return known;
  const p = new Promise<void>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.async = true;
    el.onerror = () => {
      scripts.delete(src);
      reject(new Error("script"));
    };
    if (ready) ready(resolve);
    else el.onload = () => resolve();
    document.head.appendChild(el);
  });
  scripts.set(src, p);
  return p;
}

// ---------------------------------------------------------------------------
// HTML5 <video>

export function html5Adapter(video: HTMLVideoElement, events: AdapterEvents): PlayerAdapter {
  let ready = false;
  const onMeta = () => {
    if (ready) return;
    ready = true;
    events.onReady(Number.isFinite(video.duration) ? video.duration : null);
  };
  const onPlay = () => events.onPlayingChange(true);
  const onPause = () => events.onPlayingChange(false);
  const onEnded = () => events.onEnded();
  const onError = () => events.onError(UNAVAILABLE);
  video.addEventListener("loadedmetadata", onMeta);
  video.addEventListener("play", onPlay);
  video.addEventListener("pause", onPause);
  video.addEventListener("ended", onEnded);
  video.addEventListener("error", onError);
  if (video.readyState >= 1) onMeta();
  // A broken link (a 404, say) can fail before these listeners are added:
  // say so instead of loading forever. After a tick, once the caller has
  // this adapter.
  const failedEarly = video.error ? window.setTimeout(onError, 0) : null;
  let pendingPlay: (() => void) | null = null;
  return {
    // Play right after a seek ("Rewatch"): wait until the seek is done.
    // WebKit on Linux (the cloud checks) could drop a play() asked for
    // mid-seek and leave the video paused at the rewatch point.
    play: () => {
      if (pendingPlay) video.removeEventListener("seeked", pendingPlay);
      pendingPlay = null;
      const go = () => {
        pendingPlay = null;
        void video.play().catch(() => events.onPlayingChange(false));
      };
      if (video.seeking) {
        pendingPlay = go;
        video.addEventListener("seeked", go, { once: true });
      } else go();
    },
    pause: () => {
      if (pendingPlay) video.removeEventListener("seeked", pendingPlay);
      pendingPlay = null;
      video.pause();
    },
    seek: (s) => {
      video.currentTime = s;
    },
    time: () => video.currentTime,
    duration: () => (Number.isFinite(video.duration) ? video.duration : null),
    playing: () => !video.paused && !video.ended,
    setRate: (r) => {
      video.playbackRate = r;
    },
    setCaptions: (on) => {
      const tracks = Array.from(video.textTracks ?? []);
      if (tracks.length === 0) return false;
      for (const t of tracks) t.mode = on && t === tracks[0] ? "showing" : "disabled";
      return true;
    },
    destroy: () => {
      video.removeEventListener("loadedmetadata", onMeta);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onError);
      if (failedEarly !== null) window.clearTimeout(failedEarly);
      if (pendingPlay) video.removeEventListener("seeked", pendingPlay);
      video.pause();
    },
  };
}

// ---------------------------------------------------------------------------
// YouTube

type YTPlayer = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  setPlaybackRate(r: number): void;
  loadModule(m: string): void;
  unloadModule(m: string): void;
  setOption(m: string, k: string, v: unknown): void;
  destroy(): void;
};
type YTNamespace = {
  Player: new (el: HTMLElement, options: Record<string, unknown>) => YTPlayer;
  PlayerState: { PLAYING: number; ENDED: number; PAUSED: number };
};

export async function youtubeAdapter(
  el: HTMLElement,
  videoId: string,
  options: { start: number; end: number | null; captionsOn: boolean },
  events: AdapterEvents,
): Promise<PlayerAdapter> {
  const w = window as unknown as { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void };
  await loadScript("https://www.youtube.com/iframe_api", (resolve) => {
    const before = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      before?.();
      resolve();
    };
  });
  const YT = w.YT!;
  let isPlaying = false;
  let last = options.start;
  return new Promise<PlayerAdapter>((resolve) => {
    const player: YTPlayer = new YT.Player(el, {
      videoId,
      width: "100%",
      height: "100%",
      playerVars: {
        controls: 0,
        disablekb: 1,
        rel: 0,
        playsinline: 1,
        modestbranding: 1,
        iv_load_policy: 3,
        cc_load_policy: options.captionsOn ? 1 : 0,
        start: Math.floor(options.start),
        ...(options.end ? { end: Math.ceil(options.end) } : {}),
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          const d = player.getDuration();
          events.onReady(d > 0 ? d : null);
          resolve(adapter);
        },
        onStateChange: (e: { data: number }) => {
          isPlaying = e.data === YT.PlayerState.PLAYING;
          events.onPlayingChange(isPlaying);
          if (e.data === YT.PlayerState.ENDED) events.onEnded();
        },
        // 2: bad id; 5: HTML5 error; 100: removed or private; 101/150: embedding turned off.
        onError: () => events.onError(UNAVAILABLE),
      },
    });
    const adapter: PlayerAdapter = {
      play: () => player.playVideo(),
      pause: () => player.pauseVideo(),
      seek: (s) => {
        last = s;
        player.seekTo(s, true);
      },
      time: () => {
        try {
          last = player.getCurrentTime() ?? last;
        } catch {
          // Not ready yet.
        }
        return last;
      },
      duration: () => {
        const d = player.getDuration();
        return d > 0 ? d : null;
      },
      playing: () => isPlaying,
      setRate: (r) => player.setPlaybackRate(r),
      setCaptions: (on) => {
        try {
          if (on) {
            player.loadModule("captions");
            player.setOption("captions", "track", { languageCode: document.documentElement.lang || "en" });
          } else {
            player.unloadModule("captions");
          }
          return true;
        } catch {
          return false;
        }
      },
      destroy: () => player.destroy(),
    };
  });
}

// ---------------------------------------------------------------------------
// Vimeo

type VimeoPlayer = {
  on(event: string, cb: (data: { seconds?: number; duration?: number }) => void): void;
  play(): Promise<void>;
  pause(): Promise<void>;
  setCurrentTime(s: number): Promise<number>;
  getDuration(): Promise<number>;
  setPlaybackRate(r: number): Promise<number>;
  getTextTracks(): Promise<{ language: string; kind: string }[]>;
  enableTextTrack(language: string, kind?: string): Promise<unknown>;
  disableTextTrack(): Promise<void>;
  ready(): Promise<void>;
  destroy(): Promise<void>;
};

export async function vimeoAdapter(
  el: HTMLElement,
  providerId: string,
  options: { start: number; captionsOn: boolean },
  events: AdapterEvents,
): Promise<PlayerAdapter> {
  await loadScript("https://player.vimeo.com/api/player.js");
  const Vimeo = (window as unknown as { Vimeo: { Player: new (el: HTMLElement, o: Record<string, unknown>) => VimeoPlayer } }).Vimeo;
  const [id, hash] = providerId.split(":");
  const player = new Vimeo.Player(el, {
    url: `https://vimeo.com/${id}${hash ? `/${hash}` : ""}`,
    controls: false,
    keyboard: false,
    playsinline: true,
    responsive: true,
    dnt: true,
    title: false,
    byline: false,
    portrait: false,
  });
  let now = options.start;
  let isPlaying = false;
  let length: number | null = null;
  let tracks: { language: string; kind: string }[] = [];
  player.on("timeupdate", (d) => {
    if (typeof d.seconds === "number") now = d.seconds;
  });
  player.on("play", () => {
    isPlaying = true;
    events.onPlayingChange(true);
  });
  player.on("pause", () => {
    isPlaying = false;
    events.onPlayingChange(false);
  });
  player.on("ended", () => {
    isPlaying = false;
    events.onPlayingChange(false);
    events.onEnded();
  });
  player.on("error", () => events.onError(UNAVAILABLE));
  try {
    await player.ready();
    length = await player.getDuration();
    tracks = await player.getTextTracks().catch(() => []);
    if (options.captionsOn && tracks[0]) await player.enableTextTrack(tracks[0].language, tracks[0].kind).catch(() => undefined);
  } catch {
    events.onError(UNAVAILABLE);
  }
  events.onReady(length && length > 0 ? length : null);
  return {
    play: () => void player.play().catch(() => events.onPlayingChange(false)),
    pause: () => void player.pause().catch(() => undefined),
    seek: (s) => {
      now = s;
      void player.setCurrentTime(s).catch(() => undefined);
    },
    time: () => now,
    duration: () => length,
    playing: () => isPlaying,
    setRate: (r) => void player.setPlaybackRate(r).catch(() => undefined),
    setCaptions: (on) => {
      if (tracks.length === 0) return false;
      void (on ? player.enableTextTrack(tracks[0].language, tracks[0].kind) : player.disableTextTrack()).catch(() => undefined);
      return true;
    },
    destroy: () => void player.destroy().catch(() => undefined),
  };
}
