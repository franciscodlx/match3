# Iteración 4 — Backend: cuentas anónimas, ranking y reto por enlace

Plan: https://claude.ai/artifact/Umh86dTyscLsmjDhtdLxuk · Criterio de salida: "retar a un amigo
por enlace funciona".

| Etapa | Contenido |
| --- | --- |
| 4.1 | `apps/api` (Fastify + Postgres): cuentas anónimas con token (en la base solo su SHA-256), puntajes **validados re-simulando con `game-core`**, ranking por nivel; `dealLevel` compartido por app, bot y servidor |
| 4.2 | La app crea su cuenta en el primer envío (token en el llavero de iOS), manda cada partida terminada por una cola local que aguanta estar sin red, muestra su lugar en la tarjeta final, pantalla de ranking y nombre en ajustes |
| 4.3 | Reto por enlace: una victoria limpia se vuelve `/r/<código>`; la página tiene vista previa Open Graph y abre la app; el amigo juega el mismo tablero gratis y el servidor valida su intento |
| 4.4 | Despliegue en el homelab (nitro-lab) detrás de su Cloudflare Tunnel en `https://match3.franciscodlx.dev`, universal links, límite de peticiones, cuenta y cola separadas por servidor |

## Cómo se valida un puntaje

La app nunca dice cuántos puntos hizo. Manda `nivel + reparto + swaps + continuesAt`; el servidor
repite la partida con el mismo motor determinista y toma el resultado de ahí. Se rechaza: swap
imposible, partida sin terminar, más movimientos de los que da el nivel, un "continuar" donde la
partida no estaba perdida, o cualquier campo extra (p. ej. un `score` inventado).

Reglas del ranking: mejor puntaje por jugador, solo victorias **sin** movimientos extra (se compran
con monedas y el ranking no debe comprarse); empate para quien llegó primero. Un reto solo se crea
desde una victoria limpia y su intento no admite "continuar". La API nunca entrega los swaps de
quien reta, solo el tablero y el puntaje a superar.

## Producción

```
iPhone ──https──▶ Cloudflare (TLS, DNS) ──túnel nitro-lab──▶ cloudflared (host)
                                                   └──▶ 127.0.0.1:8790 → match3-api-1 → match3-db-1
```

- Compose propio `match3` en `~/match3` del homelab: API + Postgres 17, solo en `127.0.0.1:8790`.
  La contraseña de la base se generó en el servidor (`~/match3/.env`, nunca en git ni en el chat).
- Ruta del túnel (panel de Cloudflare → Tunnels → nitro-lab → Routes → Published application):
  `match3.franciscodlx.dev` → `http://localhost:8790`.
- Desplegar de nuevo: `deploy/deploy.sh` (copia las fuentes, construye la imagen allá, levanta y
  espera `/health`).
- Universal links: `/.well-known/apple-app-site-association` (App ID
  `Z2G8RSF85P.com.helmmxfarma.match3`, rutas `/r/*`); la CDN de Apple ya lo sirve.
- Límite: 240 peticiones por minuto por visitante (IP de `cf-connecting-ip`).

## Prueba (30 nov 2026)

| Qué | Resultado |
| --- | --- |
| Partidas al servidor local (4.2) | nivel 5 ganado, 6,890 pts, validado; nombre cambiado desde ajustes |
| Reto local (4.3) | reto creado en el nivel 6 (1,820 pts) y jugado desde el enlace con el mismo tablero |
| Producción (4.4) | cuenta nueva, nivel 7 ganado (3,150 pts, #1), reto `QbBCR6A5` creado y compartido |
| Universal link | el enlace `https://…/r/<id>` abre la app directo en el reto |
| Página sin la app | se ve desde cualquier red con su vista previa |
| Errores en producción | ninguno 5xx |

Pruebas automáticas: 15 de la API en memoria y 25 contra Postgres; 38 de `game-core`, 3 de
`levels`, 25 de `meta`.

**Veredicto: iteración 4 cerrada.** Retar por enlace funciona de punta a punta en producción. La
prueba con el teléfono de un amigo queda para TestFlight (iteración 6): hoy la app solo se instala
como build de desarrollo en dispositivos registrados.

## Pendientes conocidos

1. **El ranking acepta el reparto que elige la app.** Alguien con el bot podría buscar un tablero
   fácil. Se cierra haciendo que el servidor reparta (`POST /v1/deals` firmado) sin cambiar lo demás.
   Iteración 6, junto con la analítica.
2. **El túnel nitro-lab vive en el panel de Cloudflare**, no en `infra/franciscodlx` como pide su
   regla. Pasarlo a OpenTofu = importar el túnel y declarar todas sus rutas en `sites`.
3. **Respaldos** de `match3-db-1`: falta un `pg_dump` diario al disco externo del homelab.
4. Los comandos de compose en el servidor necesitan `--env-file .env`
   (`docker compose -f src/deploy/compose.yaml --env-file .env …`).

## Notas para la iteración 5

- Modo AR del tablero + captura de clip. El motor y el reto no cambian: un reto puede jugarse en AR
  con el mismo `dealLevel`.
