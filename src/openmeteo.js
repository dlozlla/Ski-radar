import { MODELS, AUTO } from './models.js';

const VARS = {
  T: 'temperature_2m', P: 'precipitation', RH: 'relative_humidity_2m', SW: 'shortwave_radiation',
  wind: 'wind_speed_10m', gust: 'wind_gusts_10m', cloud: 'cloud_cover', low: 'cloud_cover_low',
};
export const FORECAST_DAYS = 15;
const PAST_DAYS = 92; // máximo de la API: reconstruye el manto de la temporada

/** Altitudes de estudio de una estación. */
export function bandsOf(resort) {
  return [
    { id: 'base', name: 'Base', elevation: resort.base },
    { id: 'media', name: 'Media', elevation: Math.round((resort.base + resort.top) / 2) },
    { id: 'cima', name: 'Cima', elevation: resort.top },
  ];
}

/** Convierte el formato de columnas de Open-Meteo en una lista de horas, hasta donde llegue el modelo. */
export function parseHourly(hourly, suffix = '') {
  const cols = Object.entries(VARS).map(([k, v]) => [k, hourly[v + suffix] ?? []]);
  const out = [];
  for (let i = 0; i < hourly.time.length; i++) {
    const h = { time: hourly.time[i] };
    for (const [k, col] of cols) h[k] = col[i] ?? null;
    out.push(h);
  }
  while (out.length && (out.at(-1).T === null || out.at(-1).P === null)) out.pop();
  return out;
}

async function request(resort, extra) {
  const bands = bandsOf(resort);
  const q = new URLSearchParams({
    latitude: bands.map(() => resort.lat).join(','),
    longitude: bands.map(() => resort.lon).join(','),
    elevation: bands.map((b) => b.elevation).join(','),
    timezone: 'auto',
    forecast_days: FORECAST_DAYS,
    ...extra,
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(30_000) });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(`Open-Meteo respondió ${res.status}${body?.reason ? `: ${body.reason}` : ''}`);
  return Array.isArray(body) ? body : [body];
}

/**
 * Descarga la predicción de todos los modelos.
 * `past` es la serie previa a hoy, común a todos; `models[id]` empieza hoy a las 00 h.
 * Cada serie es una lista con una entrada por altitud (base, media, cima).
 */
export async function fetchWeather(resort) {
  const vars = Object.values(VARS).join(',');
  const others = MODELS.map((m) => m.id).filter((id) => id !== AUTO);
  const [main, multi] = await Promise.all([
    request(resort, { hourly: `${vars},snow_depth`, past_days: PAST_DAYS }),
    request(resort, { hourly: vars, models: others.join(',') }),
  ]);
  const today = multi[0].hourly.time[0].slice(0, 10);
  const full = main.map((b) => parseHourly(b.hourly));
  const models = { [AUTO]: full.map((hs) => hs.filter((h) => h.time >= today)) };
  for (const id of others) {
    const bands = multi.map((b) => parseHourly(b.hourly, `_${id}`));
    if (bands.every((hs) => hs.length >= 24)) models[id] = bands;
  }
  return {
    today,
    past: full.map((hs) => hs.filter((h) => h.time < today)),
    initialDepthCm: main.map((b) => (b.hourly.snow_depth?.[0] ?? 0) * 100),
    models,
  };
}
