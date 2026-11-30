// A challenge from a link (match3://reto/<id>): who challenges, the score to beat, everyone's
// attempts, and the game on that exact board. Challenges are free to play (no lives, no coins,
// no continues) and don't touch level progress: they're for playing with friends.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { dealLevel } from '@match3/game-core';
import { LEVELS } from '@match3/levels';
import { GameScreen, type ChallengeResultView } from '../../game/GameScreen';
import { playlog } from '../../game/playlog';
import { fetchChallenge, submitChallengeAttempt, type Challenge } from '../../net/api';
import { colors as theme } from '../../theme';

const fmt = (n: number) => n.toLocaleString('es-MX');

export default function ChallengeRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // 0 = intro; n = n-th game on this board
  const [result, setResult] = useState<ChallengeResultView | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    fetchChallenge(id)
      .then((c) => {
        setChallenge(c);
        if (reload === 0) playlog({ type: 'session', event: 'challenge-opened', level: c.level, mine: c.mine });
      })
      .catch(() => setFailed(true));
  }, [id, reload]);

  const level = challenge && LEVELS.find((l) => l.id === challenge.level);
  const backToIntro = useCallback(() => {
    setAttempt(0);
    setResult(null);
    setReload((n) => n + 1);
  }, []);

  if (challenge && level && attempt > 0)
    return (
      <GameScreen
        key={attempt}
        level={dealLevel(level, challenge.deal)}
        hasNext={false}
        coins={0}
        continueCost={0}
        standing={null}
        exitLabel="Reto"
        challengeResult={result}
        onEnd={(final) => {
          setResult({ kind: 'sending' });
          submitChallengeAttempt(challenge.id, final.swaps)
            .then((r) => {
              setResult({ kind: 'done', beat: r.beat, won: r.status === 'won', score: r.score, target: r.target, by: r.by });
              setChallenge(r.challenge);
              playlog({ type: 'session', event: 'challenge-played', level: challenge.level, status: r.status, beat: r.beat });
            })
            .catch(() => setResult({ kind: 'error' }));
        }}
        onWin={() => {}}
        onLoss={() => {}}
        onRetry={() => {
          setResult(null);
          setAttempt((n) => n + 1);
        }}
        onNext={() => {}}
        onExit={backToIntro}
      />
    );

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <Text style={styles.kicker}>Reto</Text>
        <Pressable onPress={close} hitSlop={10}>
          <Text style={styles.done}>Cerrar</Text>
        </Pressable>
      </View>

      {failed ? (
        <View style={styles.center}>
          <Text style={styles.dim}>No se pudo abrir este reto. Revisa tu conexión o el enlace.</Text>
          <Pressable
            style={styles.ghost}
            onPress={() => {
              setFailed(false);
              setReload((n) => n + 1);
            }}
          >
            <Text style={styles.ghostText}>Reintentar</Text>
          </Pressable>
        </View>
      ) : !challenge ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.textDim} />
        </View>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.who}>{challenge.mine ? 'Tu reto' : `${challenge.name} te reta`}</Text>
            <Text style={styles.dim}>Nivel {challenge.level} · mismo tablero para todos</Text>
            <Text style={styles.score}>{fmt(challenge.score)}</Text>
            <Text style={styles.stars}>{'★'.repeat(challenge.stars)}</Text>
            {level ? (
              <Pressable style={styles.play} onPress={() => setAttempt(1)}>
                <Text style={styles.playText}>{challenge.entries.some((e) => e.me) ? 'Jugar otra vez' : 'Aceptar el reto'}</Text>
              </Pressable>
            ) : (
              <Text style={styles.dim}>Este nivel aún no está en tu versión de Match3. Actualiza la app.</Text>
            )}
            <Text style={styles.small}>Gratis: no gasta vidas. Sin movimientos extra.</Text>
          </View>

          <Text style={styles.section}>{challenge.entries.length ? 'Quién lo ha intentado' : 'Nadie lo ha intentado todavía'}</Text>
          <FlatList
            data={challenge.entries}
            keyExtractor={(e, i) => `${i}-${e.name}`}
            contentContainerStyle={styles.list}
            renderItem={({ item: e }) => {
              const beat = e.status === 'won' && e.score > challenge.score;
              return (
                <View style={[styles.row, e.me && styles.rowMe]}>
                  <Text style={styles.name} numberOfLines={1}>
                    {beat ? '🏆 ' : ''}
                    {e.name}
                    {e.me ? ' (tú)' : ''}
                  </Text>
                  <Text style={[styles.rowScore, !beat && styles.dimScore]}>{e.status === 'won' ? fmt(e.score) : 'no lo logró'}</Text>
                </View>
              );
            }}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg, paddingHorizontal: 20, paddingTop: 64, gap: 14 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kicker: { color: theme.textDim, fontSize: 15, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1 },
  done: { color: theme.accent, fontSize: 17, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  card: { backgroundColor: theme.surface, borderRadius: 22, padding: 22, alignItems: 'center', gap: 4 },
  who: { color: theme.text, fontSize: 26, fontWeight: '900', textAlign: 'center' },
  dim: { color: theme.textDim, fontSize: 15, textAlign: 'center' },
  score: { color: theme.text, fontSize: 44, fontWeight: '900', marginTop: 8, fontVariant: ['tabular-nums'] },
  stars: { color: '#FFB400', fontSize: 22, letterSpacing: 4 },
  play: { backgroundColor: theme.accent, borderRadius: 26, paddingVertical: 14, alignSelf: 'stretch', alignItems: 'center', marginTop: 14 },
  playText: { color: '#fff', fontSize: 18, fontWeight: '800' },
  small: { color: theme.textDim, fontSize: 12, marginTop: 8 },
  ghost: { backgroundColor: theme.surfaceHi, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10 },
  ghostText: { color: theme.text, fontWeight: '700' },
  section: { color: theme.textDim, fontSize: 14, fontWeight: '700' },
  list: { gap: 6, paddingBottom: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: theme.surface, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  rowMe: { borderWidth: 2, borderColor: theme.accent },
  name: { flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' },
  rowScore: { color: theme.text, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  dimScore: { color: theme.textDim },
});
