// The board on a real table. Same engine state as the 2D game (game-core); this only draws it
// in 3D: a 32 cm tray, one sphere per piece in its color, specials marked, jelly as pink tiles.
//
// Lessons from the AR spike (ar-spike, docs/spike-results.md), kept here on purpose:
// - ViroARPlaneSelector doesn't listen to anchors: the scene forwards onAnchorFound/Updated/Removed.
// - The board lives in WORLD space at the tapped point, not as a child of the plane. ARKit merges
//   and replaces planes in the first minutes; a child of a replaced plane is destroyed, and
//   ViroKit 3.2.3 crashes (processDragging) if that happens mid-drag.
import { useEffect, useRef } from 'react';
import {
  ViroARPlaneSelector,
  ViroARScene,
  ViroAmbientLight,
  ViroAnimations,
  ViroBox,
  ViroDirectionalLight,
  ViroGameLoop,
  ViroMaterials,
  ViroNode,
  ViroPinchStateTypes,
  ViroRotateStateTypes,
  ViroSphere,
  ViroText,
} from '@reactvision/react-viro';
import { SIZE, type Cell, type Kind } from '@match3/game-core';
import { T, type PieceView } from './useArGame';
import { recordFrame } from './frames';
import { PIECE_COLORS } from '../theme';

export const CELL = 0.04; // 4 cm per cell → a 32 cm board
const BOARD = CELL * SIZE;
const PIECE_R = CELL * 0.38;
const TRAY_H = 0.008;

export type Vec3 = [number, number, number];
export type Placement = { position: Vec3; rotationY: number; scale: number };

/** What the screen hands the scene (Viro re-renders the scene when these change). */
export type ArSceneProps = {
  pieces: PieceView[];
  jelly: number[]; // layers by cell (r*8+c)
  selected: Cell | null;
  /** Placing/adjusting: the board drags, scales and rotates; pieces ignore taps. */
  adjusting: boolean;
  onTapPiece: (id: number) => void;
  placement: Placement | null;
  onPlace: (p: Placement) => void;
  onPlacement: (p: Placement) => void;
  /** Bumped by the screen to forget the plane and place again. */
  resetKey: number;
};

ViroMaterials.createMaterials({
  tray: { diffuseColor: '#1A2036', lightingModel: 'Blinn', shininess: 0.2 },
  rim: { diffuseColor: '#262E4A', lightingModel: 'Blinn' },
  jelly1: { diffuseColor: 'rgba(255,122,198,0.55)', lightingModel: 'Constant', blendMode: 'Alpha' },
  jelly2: { diffuseColor: 'rgba(255,122,198,0.85)', lightingModel: 'Constant', blendMode: 'Alpha' },
  stripe: { diffuseColor: '#FFFFFF', lightingModel: 'Constant' },
  select: { diffuseColor: 'rgba(255,212,92,0.9)', lightingModel: 'Constant', blendMode: 'Alpha' },
  colorBomb: { diffuseColor: '#F4F4F8', lightingModel: 'Blinn', shininess: 1 },
  ...Object.fromEntries(PIECE_COLORS.map((c, i) => [`piece${i}`, { diffuseColor: c, lightingModel: 'Blinn', shininess: 0.6 }])),
});

/** Cell (r, c) → local position on the tray. Row 0 is the far edge, as on screen. */
export const cellPosition = (r: number, c: number, lift = 0): Vec3 => [
  (c - (SIZE - 1) / 2) * CELL,
  TRAY_H + PIECE_R + lift,
  (r - (SIZE - 1) / 2) * CELL,
];

// Every animation is registered up front, in one call, before any node can ask for it: a name
// registered in the same render that uses it may not reach ViroKit in time, and then the piece
// never moves. Moves: every target cell × every duration a turn can use (swap, falls of 1..15 rows).
const DURATIONS = [T.swap, ...Array.from({ length: 2 * SIZE - 1 }, (_, d) => T.fallBase + T.fallPerRow * (d + 1))];
const moveName = (r: number, c: number, ms: number) => `mv_${r}_${c}_${ms}`;
ViroAnimations.registerAnimations({
  pop: { properties: { scaleX: 0.01, scaleY: 0.01, scaleZ: 0.01 }, duration: T.clear - 20, easing: 'EaseIn' },
  ...Object.fromEntries(
    DURATIONS.flatMap((ms) =>
      Array.from({ length: SIZE * SIZE }, (_, i) => {
        const [x, , z] = cellPosition(Math.floor(i / SIZE), i % SIZE);
        return [moveName(Math.floor(i / SIZE), i % SIZE, ms), { properties: { positionX: x, positionZ: z }, duration: ms, easing: 'EaseOut' }];
      }),
    ),
  ),
});

export function ArBoardScene(props: { sceneNavigator: { viroAppProps: ArSceneProps } }) {
  const { pieces, jelly, selected, adjusting, onTapPiece, placement, onPlace, onPlacement, resetKey } =
    props.sceneNavigator.viroAppProps;
  const selector = useRef<ViroARPlaneSelector>(null);
  const pinchBase = useRef(1);
  const rotateBase = useRef(0);

  // "Recolocar": forget the selected plane so the next tap places the board again.
  useEffect(() => {
    if (resetKey > 0) selector.current?.reset();
  }, [resetKey]);

  const onPinch = (state: number, factor: number) => {
    if (!placement) return;
    if (state === ViroPinchStateTypes.PINCH_START) pinchBase.current = placement.scale;
    onPlacement({ ...placement, scale: Math.min(3, Math.max(0.5, pinchBase.current * factor)) });
  };
  const onRotate = (state: number, factor: number) => {
    if (!placement) return;
    if (state === ViroRotateStateTypes.ROTATE_START) rotateBase.current = placement.rotationY;
    onPlacement({ ...placement, rotationY: rotateBase.current - factor });
  };

  return (
    <ViroARScene
      anchorDetectionTypes={['PlanesHorizontal']}
      onAnchorFound={(a) => selector.current?.handleAnchorFound(a)}
      onAnchorUpdated={(a) => selector.current?.handleAnchorUpdated(a)}
      onAnchorRemoved={(a) => a && selector.current?.handleAnchorRemoved(a)}
    >
      <ViroGameLoop onUpdate={({ dt }) => recordFrame(dt)} />
      <ViroAmbientLight color="#ffffff" intensity={350} />
      <ViroDirectionalLight color="#ffffff" direction={[0.2, -1, -0.4]} />

      {!placement && (
        <ViroText
          text="Mueve el iPhone sobre la mesa y toca el plano"
          position={[0, 0, -1]}
          scale={[0.22, 0.22, 0.22]}
          width={4}
          height={1}
          textClipMode="None"
          style={{ fontFamily: 'Arial', fontSize: 26, color: '#ffffff', textAlign: 'center' }}
        />
      )}

      <ViroARPlaneSelector
        ref={selector}
        alignment="Horizontal"
        onPlaneSelected={(_plane, tap) => {
          if (!tap) return; // no world hit: tap again
          onPlace({ position: tap, rotationY: 0, scale: 1 });
        }}
      />

      {placement && (
        <ViroNode
          position={placement.position}
          rotation={[0, placement.rotationY, 0]}
          scale={[placement.scale, placement.scale, placement.scale]}
          dragType="FixedToWorld"
          onDrag={adjusting ? (to) => onPlacement({ ...placement, position: [to[0], to[1], to[2]] }) : undefined}
          onPinch={adjusting ? onPinch : undefined}
          onRotate={adjusting ? onRotate : undefined}
        >
          {/* Tray with a rim, so the board reads as an object on the table. */}
          <ViroBox position={[0, TRAY_H / 2, 0]} scale={[BOARD + CELL * 0.4, TRAY_H, BOARD + CELL * 0.4]} materials={['rim']} />
          <ViroBox position={[0, TRAY_H + 0.0005, 0]} scale={[BOARD, 0.001, BOARD]} materials={['tray']} />

          {jelly.map((layers, i) =>
            layers > 0 ? (
              <ViroBox
                key={`j${i}`}
                position={[cellPosition(Math.floor(i / SIZE), i % SIZE)[0], TRAY_H + 0.0015, cellPosition(Math.floor(i / SIZE), i % SIZE)[2]]}
                scale={[CELL * 0.9, 0.002, CELL * 0.9]}
                materials={[layers > 1 ? 'jelly2' : 'jelly1']}
              />
            ) : null,
          )}

          {selected && (
            <ViroBox
              position={[cellPosition(selected.r, selected.c)[0], TRAY_H + 0.002, cellPosition(selected.r, selected.c)[2]]}
              scale={[CELL * 0.96, 0.003, CELL * 0.96]}
              materials={['select']}
            />
          )}

          {pieces.map((p) => (
            <ViroNode
              key={`${p.id}:${p.ver}`}
              position={p.from ? cellPosition(p.from[0], p.from[1]) : cellPosition(p.r, p.c)}
              animation={p.from ? { name: moveName(p.r, p.c, p.ms), run: true, loop: false } : undefined}
              onClick={adjusting ? undefined : () => onTapPiece(p.id)}
            >
              <ViroNode animation={p.popping ? { name: 'pop', run: true, loop: false } : undefined}>
                <Piece color={p.color} kind={p.kind} />
              </ViroNode>
            </ViroNode>
          ))}
        </ViroNode>
      )}
    </ViroARScene>
  );
}

/** A piece: colored sphere; lines get a white band, bombs are cubes, the color bomb is white. */
function Piece({ color, kind }: { color: number; kind: Kind }) {
  if (kind === 'colorBomb') return <ViroSphere radius={PIECE_R * 1.1} materials={['colorBomb']} />;
  if (kind === 'bomb') {
    const s = PIECE_R * 1.6;
    return <ViroBox scale={[s, s, s]} materials={[`piece${color}`]} />;
  }
  return (
    <ViroNode>
      <ViroSphere radius={PIECE_R} widthSegmentCount={16} heightSegmentCount={12} materials={[`piece${color}`]} />
      {(kind === 'lineH' || kind === 'lineV') && (
        <ViroBox
          scale={kind === 'lineH' ? [PIECE_R * 2.1, PIECE_R * 0.5, PIECE_R * 0.5] : [PIECE_R * 0.5, PIECE_R * 0.5, PIECE_R * 2.1]}
          materials={['stripe']}
        />
      )}
    </ViroNode>
  );
}
