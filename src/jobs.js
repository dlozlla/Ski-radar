// Descargas de Open-Meteo. El plan gratuito da 10 ms de CPU por ejecución, así que el Worker
// no interpreta los datos: los guarda como texto y los calcula el navegador.
import { weatherUrl } from '../public/lib/openmeteo.js';
import { resortById } from '../public/lib/resorts.js';

const HOUR = 3600e3;
const EVERY = { forecast: 6 * HOUR, history: 24 * HOUR };
const RETRY = 1 * HOUR; // espera tras un fallo
const MAX_BODY = 1.9e6; // D1 admite 2 MB por fila

/** Elige la descarga más atrasada, o null si todo está al día. */
export function nextJob(rows, now = Date.now()) {
  let best = null;
  for (const r of rows) {
    if (!resortById(r.resort)) continue;
    for (const kind of ['history', 'forecast']) {
      const done = r[`${kind}_at`]; const tried = r[`${kind}_tried_at`];
      if (tried && tried !== done && now - Date.parse(tried) < RETRY) continue;
      const late = done ? (now - Date.parse(done)) / EVERY[kind] : Infinity;
      if (late >= 1 && (!best || late > best.late)) best = { resort: r.resort, kind, late };
    }
  }
  return best;
}

export async function runJob(db, { resort, kind }, endpoint) {
  const at = new Date().toISOString();
  try {
    const res = await fetch(weatherUrl(resortById(resort), kind, endpoint), { signal: AbortSignal.timeout(25_000) });
    const body = await res.text();
    if (!res.ok) throw new Error(`Open-Meteo respondió ${res.status}: ${reason(body)}`);
    if (body[0] !== '[' || body.length > MAX_BODY) throw new Error('Open-Meteo devolvió datos inesperados');
    await db.saveWeather(resort, kind, at, body);
    return null;
  } catch (e) {
    console.error(`[${resort}] ${kind}:`, e.message);
    await db.saveError(resort, kind, at, e.message);
    return e.message;
  }
}

function reason(body) {
  try { return JSON.parse(body).reason ?? 'sin detalles'; } catch { return 'sin detalles'; }
}
