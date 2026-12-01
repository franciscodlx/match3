import { useState } from 'react';
import { Alert, Share } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { dealLevel } from '@match3/game-core';
import { LEVELS } from '@match3/levels';
import { CONTINUE_COST, canPlay, isUnlocked, spendCoins } from '@match3/meta';
import { GameScreen } from '../../game/GameScreen';
import { finishLoss, finishWin, type StandingView } from '../../game/session';
import { apiEnabled, createChallenge } from '../../net/api';
import { now } from '../../store/clock';
import { playlog } from '../../game/playlog';
import { getProgress, setProgress, useProgress } from '../../store/progress';

const ORDER = LEVELS.map((l) => l.id);
const newDeal = () => Math.floor(Math.random() * 1e6);

export default function LevelRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Every attempt deals a fresh board: goals, moves and jelly are fixed, the layout is not.
  // A challenge plays a fixed deal instead: see reto/[id].tsx.
  const [deal, setDeal] = useState(newDeal);
  const progress = useProgress();
  const [standing, setStanding] = useState<StandingView | null>(null);
  const index = LEVELS.findIndex((l) => l.id === id);
  // Entering a level needs a life, checked once at mount (losing this attempt must not redirect).
  const [allowed] = useState(() => index >= 0 && canPlay(getProgress(), now()) && (__DEV__ || isUnlocked(getProgress(), ORDER, id)));
  if (!allowed) return <Redirect href={{ pathname: '/', params: { nolives: index >= 0 ? '1' : undefined } }} />;

  const level = LEVELS[index];
  const next = LEVELS[index + 1];
  return (
    <GameScreen
      key={`${level.id}-${deal}`}
      level={dealLevel(level, deal)}
      hasNext={!!next}
      onWin={(r, final) => {
        const verdict = finishWin(level.id, deal, r, final);
        if (!verdict) return;
        setStanding({ kind: 'sending' });
        void verdict.then(setStanding);
      }}
      onLoss={(r, quit, final) => finishLoss(level.id, deal, r, quit, final)}
      coins={progress.coins}
      continueCost={CONTINUE_COST}
      onContinue={() => {
        const paid = spendCoins(getProgress(), CONTINUE_COST);
        if (paid) setProgress(() => paid);
        if (paid) playlog({ type: 'session', event: 'continue', level: level.id, coinsLeft: paid.coins });
        return !!paid;
      }}
      onRetry={() => {
        // The loss already cost a life; with none left, back to the map's wait screen.
        if (canPlay(getProgress(), now())) {
          setStanding(null);
          setDeal(newDeal());
        } else router.replace({ pathname: '/', params: { nolives: '1' } });
      }}
      standing={standing}
      onChallenge={
        apiEnabled
          ? async (final) => {
              try {
                const c = await createChallenge({ level: level.id, deal, swaps: final.swaps, continuesAt: final.continuesAt });
                playlog({ type: 'session', event: 'challenge-created', level: level.id, score: c.score });
                await Share.share({
                  message: `¿Me superas? Hice ${c.score.toLocaleString('es-MX')} puntos en el nivel ${level.id} de Match3. Mismo tablero para los dos: ${c.url}`,
                });
              } catch {
                Alert.alert('No se pudo crear el reto', 'Revisa tu conexión e inténtalo de nuevo.');
              }
            }
          : undefined
      }
      onOpenRanking={apiEnabled ? () => router.push({ pathname: '/ranking/[id]', params: { id: level.id } }) : undefined}
      onNext={() => next && router.replace({ pathname: '/level/[id]', params: { id: next.id } })}
      onExit={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
