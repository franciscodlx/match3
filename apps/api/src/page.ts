// The page behind a shared link (/r/:id). Chat apps read its Open Graph tags for the preview
// card; a person sees who challenged them and a button that opens the game on that board.
// Until universal links are set up (4.4, needs the public HTTPS domain), the button uses the
// app's own scheme: match3://reto/<id>.

type View = {
  id: string;
  name: string;
  level: string;
  score: number;
  stars: number;
  entries: { name: string; status: 'won' | 'lost'; score: number }[];
} | null;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const fmt = (n: number) => n.toLocaleString('es-MX');

export function challengePage(view: View, url: string): string {
  const title = view ? `${view.name} te reta en Match3` : 'Reto no encontrado · Match3';
  const desc = view
    ? `Nivel ${view.level}: ${fmt(view.score)} puntos ${'★'.repeat(view.stars)}. Mismo tablero para los dos. ¿Lo superas?`
    : 'Este reto no existe o ya no está disponible.';
  const rows = (view?.entries ?? [])
    .slice(0, 10)
    .map((e) => `<li><span>${esc(e.name)}</span><b>${e.status === 'won' ? fmt(e.score) : 'no lo logró'}</b></li>`)
    .join('');

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Match3">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta name="twitter:card" content="summary">
<style>
  :root { color-scheme: dark; --bg: #0F1220; --surface: #1A2036; --hi: #262E4A; --text: #fff; --dim: #9AA3C0; --accent: #4F7CFF; --gold: #FFB400; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: var(--bg); color: var(--text); font: 17px/1.4 -apple-system, system-ui, sans-serif;
         display: flex; align-items: center; justify-content: center; padding: 24px 16px; }
  main { width: 100%; max-width: 420px; background: var(--surface); border-radius: 24px; padding: 28px 22px; text-align: center; }
  .pieces { font-size: 34px; letter-spacing: 4px; }
  h1 { font-size: 26px; margin: 12px 0 4px; }
  .score { font-size: 40px; font-weight: 900; margin: 8px 0 0; }
  .stars { color: var(--gold); font-size: 24px; letter-spacing: 4px; }
  p { color: var(--dim); margin: 8px 0; }
  a.btn { display: block; margin-top: 20px; background: var(--accent); color: #fff; text-decoration: none; font-weight: 800;
          padding: 16px; border-radius: 28px; font-size: 18px; }
  ul { list-style: none; padding: 0; margin: 20px 0 0; text-align: left; }
  li { display: flex; justify-content: space-between; gap: 12px; background: var(--hi); border-radius: 12px; padding: 10px 14px; margin-top: 6px; }
  li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { display: block; color: var(--dim); margin-top: 16px; font-size: 13px; }
</style>
</head>
<body>
<main>
  <div class="pieces" aria-hidden="true">🔴🟡🟢🔵🟣</div>
  ${
    view
      ? `<h1>${esc(view.name)} te reta</h1>
  <p>Nivel ${esc(view.level)} · mismo tablero para los dos</p>
  <div class="score">${fmt(view.score)}</div>
  <div class="stars">${'★'.repeat(view.stars)}</div>
  <a class="btn" href="match3://reto/${esc(view.id)}">Aceptar el reto</a>
  ${rows ? `<ul>${rows}</ul>` : ''}
  <small>Necesitas Match3 instalado. Aún está en beta: pide una invitación a quien te retó.</small>`
      : `<h1>Reto no encontrado</h1><p>Este enlace no existe o ya no está disponible.</p>`
  }
</main>
</body>
</html>`;
}
