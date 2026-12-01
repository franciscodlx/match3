// Universal link: https://match3.franciscodlx.dev/r/<id> opens the app here (without the app,
// the same URL shows the web page). Same screen as match3://reto/<id>.
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function SharedChallengeLink() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={{ pathname: '/reto/[id]', params: { id } }} />;
}
