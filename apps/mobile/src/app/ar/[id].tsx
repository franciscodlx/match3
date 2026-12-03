// AR mode: play a level with the board on your table. It is a normal level game (a life on a
// loss, stars and coins on a win, sent to the ranking); only the drawing and the input change.
// Only this screen mounts Viro, so leaving it frees the camera and the GPU for the 2D game.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeepAwake } from 'expo-keep-awake';
import { ViroARSceneNavigator } from '@reactvision/react-viro';
import { dealLevel, starsFor, type GameState } from '@match3/game-core';
import { LEVELS } from '@match3/levels';
import { canPlay, isUnlocked, winCoins } from '@match3/meta';
import { ArBoardScene, type ArSceneProps, type Placement } from '../../ar/ArBoardScene';
import { useArGame } from '../../ar/useArGame';
import { share, useClipRecorder, type RecordingNavigator } from '../../ar/useClipRecorder';
import { Goals } from '../../game/Goals';
import { finishLoss, finishWin, type StandingView } from '../../game/session';
import { getThermalState, unlockArFrameRate } from '../../../modules/ar-tuning';
import { takeWindow } from '../../ar/frames';
import { playlog } from '../../game/playlog';
import { now } from '../../store/clock';
import { getProgress } from '../../store/progress';
import { colors as theme } from '../../theme';

const ORDER = LEVELS.map((l) => l.id);
const newDeal = () => Math.floor(Math.random() * 1e6);
const fmt = (n: number) => n.toLocaleString('es-MX');

export default function ArRoute() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const index = LEVELS.findIndex((l) => l.id === id);
  // Same gate as the 2D level: a life, and the level unlocked (any level in dev).
  const [allowed] = useState(() => index >= 0 && canPlay(getProgress(), now()) && (__DEV__ || isUnlocked(getProgress(), ORDER, id)));
  const [deal, setDeal] = useState(newDeal);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [renderHz, setRenderHz] = useState<number | null>(null);

  // Playtest: a sample of the AR session every 30 s (render fps, worst frame, heat), for 5.4.
  useEffect(() => {
    const openedAt = Date.now();
    playlog({ type: 'session', event: 'ar-open', level: id, thermal: getThermalState() });
    takeWindow();
    const timer = setInterval(() => {
      playlog({ type: 'session', event: 'ar-check', t: Math.round((Date.now() - openedAt) / 1000), ...takeWindow(), thermal: getThermalState() });
    }, 30_000);
    return () => {
      clearInterval(timer);
      playlog({ type: 'session', event: 'ar-close', seconds: Math.round((Date.now() - openedAt) / 1000), thermal: getThermalState() });
    };
  }, [id]);

  // ViroKit caps rendering at 30 fps on anything newer than A12; lift it once the AR view exists.
  useEffect(() => {
    let cancelled = false;
    let tries = 0;
    const attempt = async () => {
      const patched = await unlockArFrameRate(60).catch(() => -1);
      if (cancelled) return;
      if (patched > 0) return setRenderHz(60);
      if (patched < 0 || ++tries > 20) return setRenderHz(30);
      setTimeout(attempt, 250);
    };
    void attempt();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!allowed) return <Redirect href={{ pathname: '/', params: { nolives: index >= 0 ? '1' : undefined } }} />;
  return (
    <ArGame
      // A new deal = a fresh game on the same placed board.
      key={deal}
      levelId={LEVELS[index].id}
      deal={deal}
      placement={placement}
      setPlacement={setPlacement}
      renderHz={renderHz}
      onAgain={() => (canPlay(getProgress(), now()) ? setDeal(newDeal()) : router.replace({ pathname: '/', params: { nolives: '1' } }))}
    />
  );
}

function ArGame(props: {
  levelId: string;
  deal: number;
  placement: Placement | null;
  setPlacement: (p: Placement | null) => void;
  renderHz: number | null;
  onAgain: () => void;
}) {
  const { levelId, deal, placement, setPlacement, renderHz, onAgain } = props;
  const insets = useSafeAreaInsets();
  const base = LEVELS.find((l) => l.id === levelId)!;
  const [level] = useState(() => dealLevel(base, deal));
  const [adjusting, setAdjusting] = useState(!placement);
  const [resetKey, setResetKey] = useState(0);
  const [standing, setStanding] = useState<StandingView | null>(null);

  const onEnd = (final: GameState) => {
    playlog({ type: 'session', event: 'ar-game', level: levelId, status: final.status, score: final.score, swaps: final.swaps.length });
    const result = { won: final.status === 'won', stars: 0, score: final.score };
    if (final.status === 'won') {
      const verdict = finishWin(levelId, deal, { ...result, stars: starsFor(final) }, final);
      if (verdict) {
        setStanding({ kind: 'sending' });
        void verdict.then(setStanding);
      }
    } else finishLoss(levelId, deal, result, false, final);
  };
  const nav = useRef<RecordingNavigator>(null);
  const clips = useClipRecorder(nav);
  const { view, hud, goals, selected, ended, stars, tapPiece } = useArGame(level, onEnd, {
    beforeTurn: clips.beforeTurn,
    afterTurn: clips.afterTurn,
  });
  const playing = !ended;

  const leave = () => {
    // Leaving a game in progress counts as a quit (costs a life), like the 2D level.
    if (playing && hud.movesLeft < level.moves)
      finishLoss(levelId, deal, { won: false, stars: 0, score: hud.score }, true);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const sceneProps: ArSceneProps = {
    pieces: view.pieces,
    jelly: view.jelly,
    selected,
    adjusting: adjusting || !placement,
    onTapPiece: tapPiece,
    placement,
    onPlace: (p) => {
      setPlacement(p);
      setAdjusting(true);
    },
    onPlacement: setPlacement,
    resetKey,
  };

  return (
    <View style={styles.root}>
      <ViroARSceneNavigator
        ref={nav as never}
        autofocus
        initialScene={{ scene: ArBoardScene as never }}
        viroAppProps={sceneProps}
        style={styles.root}
      />

      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.row} pointerEvents="box-none">
          <Pressable style={styles.chip} onPress={leave} hitSlop={8}>
            <Text style={styles.chipText}>‹ Mapa</Text>
          </Pressable>
          <View style={styles.chip}>
            <Text style={styles.chipText}>
              Nivel {levelId}
              {__DEV__ && renderHz ? ` · ${renderHz} Hz` : ''}
            </Text>
          </View>
          {placement && (
            <Pressable style={[styles.chip, clips.manualSince !== null && styles.chipRec]} onPress={clips.toggleManual} hitSlop={8}>
              <Text style={styles.chipText}>{clips.manualSince !== null ? '■ Detener' : '● Grabar'}</Text>
            </Pressable>
          )}
          {placement && playing && (
            <Pressable style={[styles.chip, adjusting && styles.chipOn]} onPress={() => setAdjusting((a) => !a)} hitSlop={8}>
              <Text style={styles.chipText}>{adjusting ? 'Listo' : 'Ajustar'}</Text>
            </Pressable>
          )}
        </View>
        {placement && (
          <View style={styles.hud}>
            <Stat label="Movs" value={String(hud.movesLeft)} />
            <Stat label="Puntos" value={fmt(hud.score)} />
            <View style={styles.goals}>
              <Goals goals={goals} />
            </View>
          </View>
        )}
        {hud.combo > 1 && <Text style={styles.combo}>Combo ×{hud.combo}</Text>}
      </View>

      {playing && (
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]} pointerEvents="box-none">
          {!placement ? (
            <Text style={styles.hint}>Mueve el iPhone despacio sobre la mesa hasta ver el plano, y tócalo</Text>
          ) : adjusting ? (
            <View style={styles.adjust}>
              <Text style={styles.hint}>Arrastra para mover · pellizca para escalar · gira con dos dedos</Text>
              <View style={styles.row}>
                <Pressable
                  style={styles.btnGhost}
                  onPress={() => {
                    setPlacement(null);
                    setResetKey((k) => k + 1);
                  }}
                >
                  <Text style={styles.btnText}>Recolocar</Text>
                </Pressable>
                <Pressable style={styles.btn} onPress={() => setAdjusting(false)}>
                  <Text style={styles.btnText}>Jugar</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Text style={styles.hint} pointerEvents="none">
              {selected ? 'Ahora toca una pieza vecina' : 'Toca una pieza y luego su vecina para cambiarlas'}
            </Text>
          )}
        </View>
      )}

      {ended && (
        <View style={styles.overlay}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{ended.status === 'won' ? '¡Nivel superado!' : 'Sin movimientos'}</Text>
            {ended.status === 'won' && <Text style={styles.stars}>{'★'.repeat(stars) + '☆'.repeat(3 - stars)}</Text>}
            <Text style={styles.cardScore}>{fmt(ended.score)} puntos</Text>
            {ended.status === 'won' && <Text style={styles.coins}>+{winCoins(stars)} 🪙</Text>}
            {ended.status === 'won' && standing && (
              <Text style={styles.dim}>
                {standing.kind === 'sending'
                  ? 'Enviando al ranking…'
                  : standing.kind === 'ranked'
                    ? `🏆 #${standing.rank} en el ranking del nivel`
                    : standing.kind === 'offline'
                      ? 'Sin conexión: se enviará después'
                      : ''}
              </Text>
            )}
            {clips.best && (
              <Pressable
                style={styles.btnClip}
                onPress={() => share(clips.best!.url, `${clips.best!.label} en el nivel ${levelId} de Match3, sobre mi mesa 🎯`)}
              >
                <Text style={styles.btnClipText}>🎬 Compartir mejor jugada · {clips.best.label}</Text>
              </Pressable>
            )}
            {clips.failed && <Text style={styles.dim}>No se pudo grabar el clip.</Text>}
            <View style={styles.row}>
              <Pressable style={styles.btnGhost} onPress={leave}>
                <Text style={styles.btnText}>Mapa</Text>
              </Pressable>
              <Pressable style={styles.btn} onPress={onAgain}>
                <Text style={styles.btnText}>Otra vez</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const glass = 'rgba(15,18,32,0.78)';
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 16, gap: 8 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  chip: { backgroundColor: glass, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: theme.accent },
  chipRec: { backgroundColor: '#C8333A' },
  chipText: { color: theme.text, fontWeight: '700', fontSize: 14 },
  hud: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  stat: { backgroundColor: glass, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, alignItems: 'center', minWidth: 64 },
  statLabel: { color: theme.textDim, fontSize: 11, fontWeight: '700' },
  statValue: { color: theme.text, fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'] },
  goals: { flex: 1, backgroundColor: glass, borderRadius: 14, padding: 6, justifyContent: 'center' },
  combo: { alignSelf: 'center', color: '#FFB400', fontSize: 24, fontWeight: '900', textShadowColor: '#000', textShadowRadius: 6 },
  bottom: { position: 'absolute', left: 16, right: 16, bottom: 0, alignItems: 'center' },
  adjust: { alignItems: 'center', gap: 10 },
  hint: {
    color: theme.text,
    backgroundColor: glass,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    overflow: 'hidden',
  },
  btn: { backgroundColor: theme.accent, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 24 },
  btnGhost: { backgroundColor: theme.surfaceHi, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 24 },
  btnText: { color: theme.text, fontWeight: '800', fontSize: 15 },
  btnClip: { backgroundColor: '#FFB400', paddingHorizontal: 18, paddingVertical: 12, borderRadius: 24, alignSelf: 'stretch', alignItems: 'center' },
  btnClipText: { color: '#0F1220', fontWeight: '900', fontSize: 15 },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(8,10,20,0.55)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: theme.surface, borderRadius: 20, padding: 24, alignSelf: 'stretch', gap: 10, alignItems: 'center' },
  cardTitle: { color: theme.text, fontSize: 26, fontWeight: '800' },
  stars: { color: '#FFB400', fontSize: 30, letterSpacing: 6 },
  cardScore: { color: theme.good, fontSize: 22, fontWeight: '700' },
  coins: { color: '#FFD45C', fontSize: 18, fontWeight: '800' },
  dim: { color: theme.textDim, fontSize: 14, textAlign: 'center' },
});
