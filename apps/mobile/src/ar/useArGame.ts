// The AR game loop: same engine and the same turn sequence as the 2D GameScreen (swap → clear →
// fall, per cascade step), but drawn by Viro. Each piece is a PieceView; a piece that has to move
// gets a new `ver` (its Viro node remounts at `from` and runs a native animation to (r, c)), so
// motion happens on Viro's render thread, not through React frame by frame.
import { useRef, useState } from 'react';
import {
  SIZE,
  areAdjacent,
  goalProgress,
  newGame,
  playSwap,
  starsFor,
  type Board,
  type Cell,
  type GameState,
  type Kind,
  type Level,
  type TurnResult,
} from '@match3/game-core';
import { feedback } from '../game/feedback';

export const T = { swap: 160, clear: 190, fallBase: 160, fallPerRow: 45, reshuffle: 260 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type PieceView = {
  id: number;
  color: number;
  kind: Kind;
  r: number;
  c: number;
  /** Where the current move animation starts (null = standing still at r, c). */
  from: [number, number] | null;
  ms: number;
  /** Bumped for every new move: remounts the node so the animation runs from `from`. */
  ver: number;
  popping: boolean;
};

export type ArHud = { score: number; movesLeft: number; combo: number };

/** Around each valid turn, before its animation starts and after it settles (used to record clips). */
export type TurnHooks = {
  beforeTurn?: (turn: TurnResult) => Promise<void> | void;
  afterTurn?: (turn: TurnResult) => Promise<void> | void;
};

function viewsOf(b: Board): PieceView[] {
  const out: PieceView[] = [];
  b.grid.forEach((row, r) =>
    row.forEach((id, c) => {
      out[id] = { id, color: b.colors[id], kind: b.kinds[id], r, c, from: null, ms: 0, ver: 0, popping: false };
    }),
  );
  return out;
}

export function useArGame(level: Level, onEnd: (final: GameState) => void, hooks: TurnHooks = {}) {
  const [initial] = useState(() => newGame(level));
  const game = useRef<GameState>(initial);
  const [view, setView] = useState(() => ({ pieces: viewsOf(initial.board), jelly: initial.jelly }));
  const pieces = useRef<PieceView[]>(view.pieces.slice());
  const jelly = useRef(initial.jelly);
  const [hud, setHud] = useState<ArHud>({ score: 0, movesLeft: level.moves, combo: 0 });
  const [goals, setGoals] = useState(() => goalProgress(initial));
  const [selected, setSelectedState] = useState<Cell | null>(null);
  const selectedRef = useRef<Cell | null>(null);
  const setSelected = (c: Cell | null) => {
    selectedRef.current = c;
    setSelectedState(c);
  };
  const [ended, setEnded] = useState<GameState | null>(null);
  const busy = useRef(false);

  const flush = () => setView({ pieces: pieces.current.slice(), jelly: jelly.current });
  const move = (id: number, r: number, c: number, ms: number, from?: [number, number]) => {
    const p = pieces.current[id];
    pieces.current[id] = { ...p, from: from ?? [p.r, p.c], r, c, ms, ver: p.ver + 1, popping: false };
  };
  /**
   * After an animation: remount every piece that moved, standing at its final cell. If the native
   * animation ran, nothing visibly changes; if it didn't, the piece still ends where the engine says.
   */
  const settle = () => {
    pieces.current = pieces.current.map((p) => (p.from ? { ...p, from: null, ver: p.ver + 1 } : p));
  };
  /** Dev check: what is drawn must match the engine's board after every turn. */
  const verify = (b: Board) => {
    if (!__DEV__) return;
    let wrong = 0;
    b.grid.forEach((row, r) =>
      row.forEach((id, c) => {
        const p = pieces.current[id];
        if (p.r !== r || p.c !== c || p.popping || p.color !== b.colors[id] || p.kind !== b.kinds[id]) wrong++;
      }),
    );
    if (wrong) console.warn(`[ar] ${wrong} piezas dibujadas no coinciden con el tablero del motor`);
  };
  const showBoard = (b: Board) => {
    for (let id = 0; id < pieces.current.length; id++)
      pieces.current[id] = { ...pieces.current[id], color: b.colors[id], kind: b.kinds[id] };
  };

  const swap = async (a: Cell, b: Cell) => {
    busy.current = true;
    try {
      const before = game.current;
      const turn = playSwap(before, a, b);
      const idA = before.board.grid[a.r][a.c];
      const idB = before.board.grid[b.r][b.c];
      // The engine already knows how this turn ends: a recorder can start before the motion.
      if (turn.valid) await hooks.beforeTurn?.(turn);
      move(idA, b.r, b.c, T.swap);
      move(idB, a.r, a.c, T.swap);
      feedback.swap();
      flush();
      await wait(T.swap);
      settle();

      if (!turn.valid) {
        feedback.invalid();
        move(idA, a.r, a.c, T.swap);
        move(idB, b.r, b.c, T.swap);
        flush();
        await wait(T.swap);
        settle();
        flush();
        return;
      }
      setHud((h) => ({ ...h, movesLeft: turn.state.movesLeft }));

      let prev: Board = turn.swapped!;
      let score = before.score;
      for (const step of turn.steps) {
        feedback.step(step.combo, step.fired.map((f) => f.kind), step.created.length);
        for (const { r, c } of step.cleared) {
          const id = prev.grid[r][c];
          pieces.current[id] = { ...pieces.current[id], popping: true };
        }
        score += step.points;
        setHud((h) => ({ ...h, score, combo: step.combo }));
        setGoals(goalProgress({ level: before.level, score, jelly: step.jelly, collected: step.collected }));
        flush();
        await wait(T.clear);

        showBoard(step.board);
        jelly.current = step.jelly;
        // A special created by this step is born in one of the cells that just popped: remount it
        // at full size (if it also falls, its move below takes over).
        for (const { id } of step.created) {
          const p = pieces.current[id];
          pieces.current[id] = { ...p, popping: false, from: null, ver: p.ver + 1 };
        }
        let longest = 0;
        for (const m of step.moves) {
          const ms = T.fallBase + T.fallPerRow * (m.toRow - m.fromRow);
          longest = Math.max(longest, ms);
          move(m.id, m.toRow, m.col, ms, [m.fromRow, m.col]);
        }
        flush();
        await wait(longest);
        settle();
        prev = step.board;
      }

      if (turn.reshuffled) {
        for (const p of pieces.current) pieces.current[p.id] = { ...p, popping: true };
        flush();
        await wait(T.reshuffle);
        const fresh = viewsOf(turn.reshuffled);
        pieces.current = fresh.map((p) => ({ ...p, ver: pieces.current[p.id].ver + 1 }));
      }

      game.current = turn.state;
      verify(turn.state.board);
      setHud({ score: turn.state.score, movesLeft: turn.state.movesLeft, combo: 0 });
      setGoals(goalProgress(turn.state));
      flush();
      await hooks.afterTurn?.(turn);
      if (turn.state.status !== 'playing') {
        if (turn.state.status === 'won') feedback.win();
        else feedback.lose();
        await wait(400);
        setEnded(turn.state);
        onEnd(turn.state);
      }
    } finally {
      busy.current = false;
    }
  };

  /** Tap a piece to pick it, then a neighbour to swap; tapping elsewhere picks that one instead. */
  const tapPiece = (id: number) => {
    if (busy.current || game.current.status !== 'playing') return;
    const g = game.current.board.grid;
    let cell: Cell | null = null;
    for (let r = 0; r < SIZE && !cell; r++) for (let c = 0; c < SIZE; c++) if (g[r][c] === id) cell = { r, c };
    if (!cell) return;
    const sel = selectedRef.current;
    if (!sel || !areAdjacent(sel, cell)) return setSelected(sel && sel.r === cell.r && sel.c === cell.c ? null : cell);
    setSelected(null);
    void swap(sel, cell);
  };

  return { view, hud, goals, selected, ended, stars: ended ? starsFor(ended) : 0, tapPiece };
}
