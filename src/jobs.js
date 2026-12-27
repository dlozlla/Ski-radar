// Descargas pendientes: historial y previsión de Open-Meteo, y el parte de cada estación.
// El plan gratuito da 10 ms de CPU por ejecución, así que el Worker no interpreta la meteorología:
// la guarda como texto y la calcula el navegador. El parte es una página pequeña y sí se lee aquí.
import { weatherUrl } from '../public/lib/openmeteo.js';
import { resortById } from '../public/lib/resorts.js';
import { fetchBulletin } from './bulletins.js';

const HOUR = 3600e3;
const EVERY = { history: 24 * HOUR, forecast: 6 * HOUR, bulletin: 1 * HOUR };
const RETRY = 1 * HOUR; // espera tras un fallo
const MAX_BODY = 1.9e6; // D1 admite 2 MB por fila

/** Elige la descarga más atrasada, o null si todo está al día. */
export function nextJob(rows, now = Date.now()) {
  let best = null;
  const hour = new Date(now).getUTCHours();
  const night = hour < 6 || hour >= 20; // de 21 a 7 h en invierno no hay partes nuevos
  for (const r of rows) {
    const resort = resortById(r.resort);
    if (!resort) continue;
    for (const kind of Object.keys(EVERY)) {
      const done = r[`${kind}_at`]; const tried = r[`${kind}_tried_at`];
      if (kind === 'bulletin' && (!resort.bulletin || (done && night))) continue;
      if (tried && tried !== done && now - Date.parse(tried) < RETRY) continue;
      const late = done ? (now - Date.parse(done)) / EVERY[kind] : Infinity;
      if (late >= 1 && (!best || late > best.late)) best = { resort: r.resort, kind, late };
    }
  }
  return best;
}

/** Hace una descarga. Devuelve el mensaje de error, o null si ha ido bien. */
export async function runJob(db, { resort: id, kind }, env = {}) {
  const at = new Date().toISOString();
  const resort = resortById(id);
  try {
    if (kind === 'bulletin') await db.saveBulletin(id, at, await fetchBulletin(resort, env.BULLETIN_URL));
    else await db.saveWeather(id, kind, at, await fetchWeather(resort, kind, env.OPEN_METEO_URL));
    return null;
  } catch (e) {
    console.error(`[${id}] ${kind}:`, e.message);
    await (kind === 'bulletin' ? db.saveBulletinError : db.saveError)(id, kind, at, e.message);
    return e.message;
  }
}

async function fetchWeather(resort, kind, endpoint) {
  const res = await fetch(weatherUrl(resort, kind, endpoint), { signal: AbortSignal.timeout(25_000) });
  const body = await res.text();
  if (!res.ok) throw new Error(`Open-Meteo respondió ${res.status}: ${reason(body)}`);
  if (body[0] !== '[' || body.length > MAX_BODY) throw new Error('Open-Meteo devolvió datos inesperados');
  return body;
}

function reason(body) {
  try { return JSON.parse(body).reason ?? 'sin detalles'; } catch { return 'sin detalles'; }
}
