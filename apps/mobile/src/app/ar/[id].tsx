// AR mode: the level's board on your table. Iteration 5.1 places and shows it; play comes in 5.2.
// Only this screen mounts Viro, so leaving it frees the camera and the GPU for the 2D game.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeepAwake } from 'expo-keep-awake';
import { ViroARSceneNavigator } from '@reactvision/react-viro';
import { dealLevel, newGame } from '@match3/game-core';
import { LEVELS } from '@match3/levels';
import { ArBoardScene, type ArSceneProps, type Placement } from '../../ar/ArBoardScene';
import { unlockArFrameRate } from '../../../modules/ar-tuning';
import { colors as theme } from '../../theme';

export default function ArRoute() {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const level = LEVELS.find((l) => l.id === id) ?? LEVELS[0];
  const [game] = useState(() => newGame(dealLevel(level, Math.floor(Math.random() * 1e6))));
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [renderHz, setRenderHz] = useState<number | null>(null);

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

  const sceneProps: ArSceneProps = {
    board: game.board,
    jelly: game.jelly,
    placement,
    onPlace: setPlacement,
    onPlacement: setPlacement,
    resetKey,
  };

  return (
    <View style={styles.root}>
      <ViroARSceneNavigator autofocus initialScene={{ scene: ArBoardScene as never }} viroAppProps={sceneProps} style={styles.root} />

      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <Pressable style={styles.chip} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={8}>
          <Text style={styles.chipText}>‹ Mapa</Text>
        </Pressable>
        <View style={styles.chip}>
          <Text style={styles.chipText}>
            Nivel {level.id}
            {__DEV__ && renderHz ? ` · ${renderHz} Hz` : ''}
          </Text>
        </View>
        {placement && (
          <Pressable
            style={styles.chip}
            onPress={() => {
              setPlacement(null);
              setResetKey((k) => k + 1);
            }}
            hitSlop={8}
          >
            <Text style={styles.chipText}>Recolocar</Text>
          </Pressable>
        )}
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]} pointerEvents="none">
        <Text style={styles.hint}>
          {placement
            ? 'Arrastra para mover · pellizca para escalar · gira con dos dedos'
            : 'Mueve el iPhone despacio sobre la mesa hasta ver el plano, y tócalo'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  chip: { backgroundColor: 'rgba(15,18,32,0.75)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { color: theme.text, fontWeight: '700', fontSize: 14 },
  bottom: { position: 'absolute', left: 16, right: 16, bottom: 0, alignItems: 'center' },
  hint: {
    color: theme.text,
    backgroundColor: 'rgba(15,18,32,0.75)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    overflow: 'hidden',
  },
});
