// Meteorología INVENTADA para probar la app sin servidor ni conexión: abre la página con ?demo
import { FORECAST_DAYS, bandsOf } from './openmeteo.js';
import { MODELS } from './models.js';
import { todayLocal } from './resorts.js';

const REACH = { icon_seamless: 7, gem_seamless: 10, meteofrance_seamless: 4 };
const BIAS = [0, -0.2, 0.5, 0.15, -0.6, 0.1];
// Guion por día desde hoy: [temperatura media a 1.500 m, mm de precipitación, racha km/h, nubosidad %, si solo nieva desde las 18 h]
const SCRIPT = [
  [-3, 0, 25, 20], [-4, 14, 40, 95], [-6, 22, 50, 100], [-7, 16, 30, 40, true], [-5, 0, 20, 5],
  [-2, 0, 20, 10], [1, 0, 25, 15], [4, 0, 30, 20], [5, 0, 35, 40], [3, 16, 85, 100],
  [-5, 1, 60, 80], [-6, 0, 30, 30], [-4, 12, 35, 90], [-4, 2, 30, 60], [-2, 0, 25, 30],
];
// Los modelos con sesgo negativo no ven la nevada de esa noche, sino lluvia al día siguiente: así se ve el aviso de que no coinciden
const OTHER = { 3: [-7, 0, 30, 40], 4: [4, 10, 60, 100] };

function hoursFor(dates, dz, bias) {
  return dates.flatMap(({ date, i, lead }) => {
    const s = (bias < 0 && OTHER[i]) || SCRIPT[i] || [Math.sin(i / 5) * 4 - 1, i % 6 === 0 ? 18 : 0, 30, i % 6 === 0 ? 95 : 35];
    const drift = bias * Math.min(1, Math.max(0, lead) / 10);
    return Array.from({ length: 24 }, (_, h) => {
      const sun = Math.max(0, Math.sin(((h - 8) / 10) * Math.PI));
      return {
        time: `${date}T${String(h).padStart(2, '0')}:00`,
        T: s[0] - dz * 0.0065 + drift * 3 + 4 * Math.sin(((h - 9) / 24) * 2 * Math.PI),
        P: Math.max(0, (s[4] ? (h < 18 ? 0 : s[1] / 6) : s[1] / 24) * (1 + drift)), RH: s[1] ? 92 : 60, SW: 450 * sun * (1 - s[3] / 140),
        wind: s[2] * 0.5, gust: s[2] * (1 + drift * 0.3), cloud: s[3], low: s[3] * 0.8,
      };
    });
  });
}

/** Mismo formato que toWeather(). `daysAgo` imita una captura antigua, algo distinta de la de hoy. */
export function demoWeather(resort, daysAgo = 0, now = new Date()) {
  const noon = Date.parse(`${todayLocal(now)}T12:00Z`);
  const dates = (from, to) => Array.from({ length: to - from }, (_, k) => ({
    date: new Date(noon + (from + k) * 864e5).toISOString().slice(0, 10), i: from + k, lead: from + k + daysAgo,
  }));
  const dz = bandsOf(resort).map((b) => b.elevation - 1500);
  const models = {};
  MODELS.forEach(({ id }, n) => {
    models[id] = dz.map((z) => hoursFor(dates(-daysAgo, (REACH[id] ?? FORECAST_DAYS) - daysAgo), z, BIAS[n] - daysAgo * 0.25));
  });
  return {
    today: dates(-daysAgo, 1)[0].date,
    past: dz.map((z) => hoursFor(dates(-60, -daysAgo), z, 0)),
    initialDepthCm: [0, 5, 10], models,
  };
}

/** Partes INVENTADOS de los últimos días para la demo. */
export function demoBulletins(now = new Date()) {
  const noon = Date.parse(`${todayLocal(now)}T12:00Z`);
  return [[15, 45, 'Polvo-Dura', 'polvo_dura'], [15, 50, 'Polvo-Dura', 'polvo_dura'], [20, 55, 'Polvo', 'polvo'], [10, 45, 'Dura', 'dura'], [10, 45, 'Dura', 'dura']].map(([min, max, quality, type], i) => ({
    date: new Date(noon - i * 864e5).toISOString().slice(0, 10), time: '09:05', open: true,
    km: 10.1, kmTotal: 34, runs: 10, runsTotal: 35, lifts: 7, liftsTotal: 15, min, max, quality, type,
    sectors: [['Cebolledo', 5, 10, 3, 4], ['Riopinos', 2, 6, 2, 3], ['Requejines', 3, 7, 2, 4], ['Salencias', 0, 9, 0, 4]].map(([name, a, b, c, d]) => ({ name, runs: [a, b], lifts: [c, d] })),
  }));
}
