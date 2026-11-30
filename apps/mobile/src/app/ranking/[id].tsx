// A level's ranking: best score per player (wins without extra moves), you highlighted.
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { fetchLeaderboard, flushGames, useAccount, type Leaderboard } from '../../net/api';
import { colors as theme } from '../../theme';

const fmt = (n: number) => n.toLocaleString('es-MX');

export default function Ranking() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const account = useAccount();
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Anything still queued goes first, so your latest game is on the list.
    flushGames()
      .then(() => fetchLeaderboard(id))
      .then(setBoard)
      .catch(() => setFailed(true));
  }, [id, attempt]);
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  const meOutsideTop = board?.me && !board.entries.some((e) => e.me);

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <Text style={styles.title}>Ranking · Nivel {id}</Text>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Text style={styles.done}>Listo</Text>
        </Pressable>
      </View>
      <Text style={styles.sub}>Mejor puntaje de cada jugador. Solo victorias sin movimientos extra.</Text>

      {failed ? (
        <View style={styles.center}>
          <Text style={styles.dim}>No se pudo cargar el ranking.</Text>
          <Pressable style={styles.retry} onPress={retry}>
            <Text style={styles.retryText}>Reintentar</Text>
          </Pressable>
        </View>
      ) : !board ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.textDim} />
        </View>
      ) : board.entries.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.dim}>Nadie ha superado este nivel todavía. ¡Sé el primero!</Text>
        </View>
      ) : (
        <FlatList
          data={board.entries}
          keyExtractor={(e) => String(e.rank)}
          contentContainerStyle={styles.list}
          renderItem={({ item: e }) => (
            <View style={[styles.row, e.me && styles.rowMe]}>
              <Text style={[styles.rank, e.rank <= 3 && styles.rankTop]}>{e.rank <= 3 ? ['🥇', '🥈', '🥉'][e.rank - 1] : e.rank}</Text>
              <Text style={styles.name} numberOfLines={1}>
                {e.name}
                {e.me ? ' (tú)' : ''}
              </Text>
              <Text style={styles.stars}>{'★'.repeat(e.stars)}</Text>
              <Text style={styles.score}>{fmt(e.score)}</Text>
            </View>
          )}
          ListFooterComponent={
            meOutsideTop && board.me ? (
              <View style={[styles.row, styles.rowMe, styles.footer]}>
                <Text style={styles.rank}>{board.me.rank}</Text>
                <Text style={styles.name}>{account?.name ?? 'Tú'} (tú)</Text>
                <Text style={styles.stars}>{'★'.repeat(board.me.stars)}</Text>
                <Text style={styles.score}>{fmt(board.me.score)}</Text>
              </View>
            ) : undefined
          }
        />
      )}
      {account && <Text style={styles.dim}>Apareces como «{account.name}». Cámbialo en Ajustes.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg, padding: 20, gap: 12 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  title: { color: theme.text, fontSize: 26, fontWeight: '900' },
  done: { color: theme.accent, fontSize: 17, fontWeight: '700' },
  sub: { color: theme.textDim, fontSize: 14 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  dim: { color: theme.textDim, fontSize: 14, textAlign: 'center' },
  retry: { backgroundColor: theme.surfaceHi, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10 },
  retryText: { color: theme.text, fontWeight: '700' },
  list: { gap: 6, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: theme.surface, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  rowMe: { borderWidth: 2, borderColor: theme.accent },
  footer: { marginTop: 10 },
  rank: { color: theme.textDim, fontSize: 16, fontWeight: '800', width: 32, textAlign: 'center', fontVariant: ['tabular-nums'] },
  rankTop: { fontSize: 20 },
  name: { flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' },
  stars: { color: '#FFB400', fontSize: 13 },
  score: { color: theme.text, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'], minWidth: 64, textAlign: 'right' },
});
