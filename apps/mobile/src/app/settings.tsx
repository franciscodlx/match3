import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { addCoins, livesAt, refillLives, totalStars, updateSettings } from '@match3/meta';
import { devClock, now, today, useNow } from '../store/clock';
import { devListPending, devTestNotification, enableFromSettings } from '../store/notifications';
import { resetProgress, setProgress, settleLivesNow, useProgress } from '../store/progress';
import { apiEnabled, rename, useAccount } from '../net/api';
import { colors as theme } from '../theme';

export default function Settings() {
  const progress = useProgress();
  const { sound, haptics, notifications } = progress.settings;
  const beaten = Object.values(progress.levels).filter((l) => l.wins > 0).length;
  useNow(); // keep the dev clock readout fresh

  const confirmReset = () =>
    Alert.alert('¿Borrar tu progreso?', 'Perderás tus estrellas y los niveles desbloqueados.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Borrar', style: 'destructive', onPress: resetProgress },
    ]);

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <Text style={styles.title}>Ajustes</Text>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Text style={styles.done}>Listo</Text>
        </Pressable>
      </View>

      <View style={styles.group}>
        <Row label="Sonido" value={sound} onChange={(v) => setProgress((p) => updateSettings(p, { sound: v }))} />
        <View style={styles.sep} />
        <Row label="Vibración" value={haptics} onChange={(v) => setProgress((p) => updateSettings(p, { haptics: v }))} />
        <View style={styles.sep} />
        <Row
          label="Avisos (vidas y recompensas)"
          value={notifications}
          onChange={async (v) => {
            if (v && !(await enableFromSettings())) return;
            setProgress((p) => updateSettings(p, { notifications: v }));
          }}
        />
      </View>

      {apiEnabled && <RankingName />}

      <View style={styles.group}>
        <Text style={styles.info}>
          {beaten} niveles superados · ★ {totalStars(progress)} · 🪙 {progress.coins} · 🔥 {progress.daily.streak}
        </Text>
      </View>

      <Pressable style={[styles.group, styles.danger]} onPress={confirmReset}>
        <Text style={styles.dangerText}>Borrar progreso</Text>
      </Pressable>

      {__DEV__ && (
        <View style={[styles.group, styles.dev]}>
          <Text style={styles.devTitle}>Reloj de prueba (solo desarrollo)</Text>
          <Text style={styles.info}>
            Hoy: {today()} · desfase {Math.round(devClock.offset() / 60000)} min · vidas {livesAt(progress, now()).count}
          </Text>
          <View style={styles.devRow}>
            {[
              ['+30 min', () => (devClock.advance(30 * 60_000), settleLivesNow())],
              ['+1 día', () => (devClock.advance(24 * 3600_000), settleLivesNow())],
              ['Reloj real', () => (devClock.reset(), settleLivesNow())],
              ['Vidas llenas', () => setProgress(refillLives)],
              ['+500 🪙', () => setProgress((p) => addCoins(p, 500))],
              ['Notificación en 5 s', devTestNotification],
              ['Ver avisos pendientes', devListPending],
            ].map(([label, fn]) => (
              <Pressable key={label as string} style={styles.devBtn} onPress={fn as () => void}>
                <Text style={styles.devBtnText}>{label as string}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      <Text style={styles.version}>Versión {Constants.expoConfig?.version ?? '—'}</Text>
    </View>
  );
}

/** The name other players see in the rankings. Saving creates the anonymous account if needed. */
function RankingName() {
  const account = useAccount();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const value = draft ?? account?.name ?? '';
  const save = async () => {
    const name = value.trim();
    if (!name || name === account?.name) return setDraft(null);
    setSaving(true);
    try {
      await rename(name);
      setDraft(null);
    } catch {
      Alert.alert('No se pudo guardar', 'Revisa tu conexión. Usa hasta 20 caracteres, sin < ni >.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <View style={styles.group}>
      <View style={styles.row}>
        <Text style={styles.label}>Nombre en el ranking</Text>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={setDraft}
          onSubmitEditing={save}
          onBlur={save}
          placeholder={account ? undefined : 'Tu nombre'}
          placeholderTextColor={theme.textDim}
          maxLength={20}
          editable={!saving}
          returnKeyType="done"
          autoCorrect={false}
        />
      </View>
    </View>
  );
}

function Row({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: theme.accent }} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg, padding: 20, gap: 16 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  title: { color: theme.text, fontSize: 28, fontWeight: '900' },
  done: { color: theme.accent, fontSize: 17, fontWeight: '700' },
  group: { backgroundColor: theme.surface, borderRadius: 16, paddingHorizontal: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: theme.surfaceHi },
  label: { color: theme.text, fontSize: 17 },
  input: { color: theme.text, fontSize: 17, textAlign: 'right', flex: 1, marginLeft: 12, paddingVertical: 4 },
  info: { color: theme.textDim, fontSize: 15, paddingVertical: 14 },
  danger: { paddingVertical: 14, alignItems: 'center' },
  dangerText: { color: theme.bad, fontSize: 17, fontWeight: '600' },
  dev: { paddingVertical: 12, gap: 6 },
  devTitle: { color: theme.textDim, fontSize: 13, fontWeight: '700' },
  devRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  devBtn: { backgroundColor: theme.surfaceHi, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  devBtnText: { color: theme.text, fontSize: 14, fontWeight: '600' },
  version: { color: theme.textDim, fontSize: 12, textAlign: 'center' },
});
