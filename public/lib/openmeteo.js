// Lo usan el Worker (solo las direcciones) y el navegador (direcciones e interpretación).
import { MODELS, AUTO } from './models.js';

const VARS = {
  T: 'temperature_2m', P: 'precipitation', RH: 'relative_humidity_2m', SW: 'shortwave_radiation',
  wind: 'wind_speed_10m', gust: 'wind_gusts_10m', cloud: 'cloud_cover', low: 'cloud_cover_low',
};
export const FORECAST_DAYS = 15;
export const PAUSE = 3600e3; // antes de una hora no hay nada nuevo que descargar
const PAST_DAYS = 92; // máximo de la API: reconstruye el manto de la temporada
const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

/** Altitudes de estudio de una estación. */
export function bandsOf(resort) {
  return [
    { id: 'base', name: 'Base', elevation: resort.base },
    { id: 'media', name: 'Media', elevation: Math.round((resort.base + resort.top) / 2) },
    { id: 'cima', name: 'Cima', elevation: resort.top },
  ];
}

/**
 * Dirección de cada tipo de descarga:
 * - history: los últimos 92 días, para saber cuánta nieve hay. Basta con una al día.
 * - forecast: los próximos 15 días con todos los modelos.
 */
export function weatherUrl(resort, kind, endpoint = ENDPOINT) {
  const bands = bandsOf(resort);
  const vars = Object.values(VARS).join(',');
  const q = new URLSearchParams({
    latitude: bands.map(() => resort.lat).join(','),
    longitude: bands.map(() => resort.lon).join(','),
    elevation: bands.map((b) => b.elevation).join(','),
    timezone: 'auto',
    ...(kind === 'history'
      ? { hourly: `${vars},snow_depth`, past_days: PAST_DAYS, forecast_days: 1 }
      : { hourly: vars, models: MODELS.map((m) => m.id).join(','), forecast_days: FORECAST_DAYS }),
  });
  return `${endpoint}?${q}`;
}

/** Convierte las columnas de Open-Meteo en una lista de horas, hasta donde llegue el modelo. */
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

/** Último día completo que contiene un historial. */
export const historyEnd = (history) => history[0].hourly.time.at(-1).slice(0, 10);

/**
 * Une un historial y una previsión. `past` es la serie anterior al primer día de la previsión,
 * común a todos los modelos. Cada serie tiene una entrada por altitud (base, media, cima).
 */
export function toWeather(history, forecast) {
  const today = forecast[0].hourly.time[0].slice(0, 10);
  const models = {};
  for (const { id } of MODELS) {
    let bands = forecast.map((b) => parseHourly(b.hourly, `_${id}`));
    if (id === AUTO && !bands[0].length) bands = forecast.map((b) => parseHourly(b.hourly));
    if (bands.every((hs) => hs.length >= 24)) models[id] = bands;
  }
  if (!Object.keys(models).length) throw new Error('la previsión descargada está vacía');
  return {
    today,
    past: history.map((b) => parseHourly(b.hourly).filter((h) => h.time < today)),
    initialDepthCm: history.map((b) => (b.hourly.snow_depth?.[0] ?? 0) * 100),
    models,
  };
}
