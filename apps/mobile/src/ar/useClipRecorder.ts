// Clips of the AR view (camera + board, without the buttons on top), recorded by ViroKit.
//
// Automatic: the engine knows how a turn ends before it is animated, so a turn worth showing
// (a cascade of 3+, or a special going off) is recorded from just before its swap to just after
// it settles. Only the best one of the game is kept. Manual: a record button, shared when stopped.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Share } from 'react-native';
import type { TurnResult } from '@match3/game-core';

/** The recording methods ViroARSceneNavigator exposes on its ref. */
export type RecordingNavigator = {
  _startVideoRecording: (fileName: string, saveToCameraRoll: boolean, onError: (errorCode: number) => void) => void;
  _stopVideoRecording: () => Promise<{ success: boolean; url?: string; errorCode?: number }>;
};

export type Clip = { url: string; value: number; label: string };

const TAIL_MS = 450; // keep a beat after the last piece lands
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** How show-worthy a turn is: cascades, specials going off, specials made. 0 = not worth a clip. */
export function clipValue(turn: TurnResult): number {
  const fired = turn.steps.reduce((n, s) => n + s.fired.length, 0);
  const created = turn.steps.reduce((n, s) => n + s.created.length, 0);
  const specialSwap = turn.steps[0]?.runs.length === 0 ? 2 : 0; // two specials swapped together
  if (turn.steps.length < 3 && fired + specialSwap === 0) return 0;
  return turn.steps.length * 10 + (fired + specialSwap) * 15 + created * 5;
}

const labelOf = (turn: TurnResult) => {
  const fired = turn.steps.reduce((n, s) => n + s.fired.length, 0);
  return turn.steps.length >= 3 ? `Combo ×${turn.steps.length}` : fired > 1 ? `${fired} especiales` : 'Especial';
};

export function useClipRecorder(nav: RefObject<RecordingNavigator | null>) {
  const active = useRef<{ kind: 'auto' | 'manual'; turn?: TurnResult } | null>(null);
  const [manualSince, setManualSince] = useState<number | null>(null);
  const [best, setBest] = useState<Clip | null>(null);
  const bestValue = useRef(0);
  const [failed, setFailed] = useState(false);

  const start = (kind: 'auto' | 'manual', turn?: TurnResult) => {
    if (!nav.current) return false;
    active.current = { kind, turn };
    nav.current._startVideoRecording(`match3-${kind}-${Date.now()}`, false, () => {
      active.current = null;
      setManualSince(null);
      setFailed(true);
    });
    return true;
  };
  const stop = async (): Promise<string | null> => {
    if (!active.current || !nav.current) return null;
    active.current = null;
    const r = await nav.current._stopVideoRecording().catch(() => null);
    return r?.success && r.url ? r.url : null;
  };

  // Never leave the recorder running when the screen goes away.
  useEffect(
    () => () => {
      if (active.current) void nav.current?._stopVideoRecording().catch(() => null);
    },
    [nav],
  );

  const beforeTurn = (turn: TurnResult) => {
    if (active.current) return; // a manual recording already covers it
    const value = clipValue(turn);
    if (value > bestValue.current) start('auto', turn);
  };

  const afterTurn = async () => {
    const rec = active.current;
    if (rec?.kind !== 'auto' || !rec.turn) return;
    await wait(TAIL_MS);
    const url = await stop();
    const value = clipValue(rec.turn);
    if (url && value > bestValue.current) {
      bestValue.current = value;
      setBest({ url, value, label: labelOf(rec.turn) });
    }
  };

  const toggleManual = async () => {
    if (active.current?.kind === 'manual') {
      setManualSince(null);
      const url = await stop();
      if (url) await share(url, 'Mi partida de Match3 en realidad aumentada');
      return;
    }
    if (active.current) await stop(); // drop an automatic clip in progress
    setFailed(false);
    if (start('manual')) setManualSince(Date.now());
  };

  return { beforeTurn, afterTurn, toggleManual, manualSince, best, failed };
}

export const share = (url: string, message: string) => Share.share({ url, message }).catch(() => null);
