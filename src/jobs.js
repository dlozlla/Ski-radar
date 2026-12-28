// Descargas pendientes: historial y previsión de Open-Meteo, y el parte de cada estación.
// El plan gratuito da 10 ms de CPU por ejecución, así que el Worker no interpreta la meteorología:
// la guarda como texto y la calcula el navegador. El parte es pequeño y sí se lee aquí.
import { weatherUrl, PAUSE } from '../public/lib/openmeteo.js';
import { resortById, sharing, timeLocal, tooSoon } from '../public/lib/resorts.js';
import { fetchBulletin, SOURCES } from './bulletins.js';

const HOUR = 3600e3;
const EVERY = { history: 24 * HOUR, forecast: 6 * HOUR };
const RETRY = 1 * HOUR; // espera tras un fallo
const RETRY_BY_HAND = HOUR / 6; // lo mismo, si alguien pide reintentarlo
const MAX_BODY = 1.9e6; // D1 admite 2 MB por fila

/** Elige la descarga más atrasada, o null si todo está al día. */
export function nextJob(rows, now = Date.now()) {
  let best = null;
  const local = Number(timeLocal(new Date(now)).slice(0, 2));
  // El parte se lee a las horas en que su fuente trae novedades: 1 o más si ha pasado alguna desde la última lectura
  const bulletinLate = ({ bulletin }, done) => {
    const { hours } = SOURCES[bulletin.name];
    const last = hours.findLast((h) => h <= local) ?? hours.at(-1) - 24;
    const release = (Math.floor(now / HOUR) - (local - last)) * HOUR;
    return done < release ? 1 + (now - release) / HOUR : 0;
  };
  for (const r of rows) {
    const resort = resortById(r.resort);
    if (!resort) continue;
    for (const kind of ['history', 'forecast', 'bulletin']) {
      const done = r[`${kind}_at`]; const tried = r[`${kind}_tried_at`];
      if (kind === 'bulletin' && (!resort.bulletin || tooSoon(resort, done, now))) continue;
      if (tried && tried !== done && now - Date.parse(tried) < RETRY) continue;
      const late = !done ? Infinity : kind === 'bulletin' ? bulletinLate(resort, Date.parse(done)) : (now - Date.parse(done)) / EVERY[kind];
      if (late >= 1 && (!best || late > best.late)) best = { resort: r.resort, kind, late };
    }
  }
  return best;
}

/** Si se acaba de intentar una descarga y no toca repetirla, aunque alguien la pida a mano: las fuentes son gratuitas y no se abusa de ellas. */
export function justTried(row, kind, now = Date.now()) {
  const done = row[`${kind}_at`]; const tried = row[`${kind}_tried_at`];
  const pause = tried !== done ? RETRY_BY_HAND : kind === 'bulletin' ? resortById(row.resort).bulletin.pause : PAUSE;
  return tried != null && now - Date.parse(tried) < pause;
}

/** Hace una descarga. Devuelve el mensaje de error, o null si ha ido bien. */
export async function runJob(db, { resort: id, kind }, env = {}) {
  const at = new Date().toISOString();
  const resort = resortById(id);
  const ids = kind === 'bulletin' && sharing(resort).map((r) => r.id); // un parte conjunto se lee una vez y vale para todas
  try {
    if (ids) await db.saveBulletin(ids, at, await fetchBulletin(resort, env));
    else await db.saveWeather(id, kind, at, await fetchWeather(resort, kind, env.OPEN_METEO_URL));
    return null;
  } catch (e) {
    console.error(`[${id}] ${kind}:`, e.message);
    await (ids ? db.saveBulletinError(ids, at, e.message) : db.saveError(id, kind, at, e.message));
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
