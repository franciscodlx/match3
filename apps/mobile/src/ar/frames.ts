// AR render metrics, fed by ViroGameLoop (Viro's own render loop) and read every 30 s by the
// screen for the playtest log. Kept outside React state: a per-frame update must never re-render.
export const SLOW_FRAME_MS = 1000 / 60 + 4; // > ~20.7 ms = a dropped frame at 60 Hz

const w = { frames: 0, slow: 0, worstMs: 0, since: Date.now() };

export function recordFrame(dtSeconds: number) {
  const ms = dtSeconds * 1000;
  w.frames++;
  if (ms > SLOW_FRAME_MS) w.slow++;
  if (ms > w.worstMs) w.worstMs = ms;
}

/** Closes the current window: average fps, % of slow frames and the worst frame since the last call. */
export function takeWindow() {
  const seconds = (Date.now() - w.since) / 1000;
  const out = {
    fps: seconds > 0 ? Math.round((w.frames / seconds) * 10) / 10 : 0,
    slowPct: w.frames ? Math.round((w.slow / w.frames) * 1000) / 10 : 0,
    worstMs: Math.round(w.worstMs),
  };
  Object.assign(w, { frames: 0, slow: 0, worstMs: 0, since: Date.now() });
  return out;
}
