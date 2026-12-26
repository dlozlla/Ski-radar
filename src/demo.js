// Meteorología INVENTADA para probar la app sin conexión (npm run demo).
import { FORECAST_DAYS, bandsOf } from './openmeteo.js';
import { MODELS } from './models.js';

const REACH = { icon_seamless: 7, gem_seamless: 10, meteofrance_seamless: 4 };
// Guion por día desde hoy: [temperatura media a 1.500 m, mm de precipitación, racha km/h, nubosidad %]
const SCRIPT = [
  [-3, 0, 25, 20], [-4, 14, 40, 95], [-6, 22, 50, 100], [-7, 3, 30, 60], [-5, 0, 20, 5],
  [-2, 0, 20, 10], [1, 0, 25, 15], [4, 0, 30, 20], [5, 0, 35, 40], [3, 16, 85, 100],
  [-5, 1, 60, 80], [-6, 0, 30, 30], [-4, 12, 35, 90], [-4, 2, 30, 60], [-2, 0, 25, 30],
];

function hoursFor(dates, dz, bias) {
  return dates.flatMap(({ date, i }) => {
    const s = SCRIPT[i] ?? [Math.sin(i / 5) * 4 - 1, i % 6 === 0 ? 18 : 0, 30, i % 6 === 0 ? 95 : 35];
    const drift = i > 0 ? bias * Math.min(1, i / 10) : 0;
    return Array.from({ length: 24 }, (_, h) => {
      const sun = Math.max(0, Math.sin(((h - 8) / 10) * Math.PI));
      return {
        time: `${date}T${String(h).padStart(2, '0')}:00`,
        T: s[0] - dz * 0.0065 + drift * 3 + 4 * Math.sin(((h - 9) / 24) * 2 * Math.PI),
        P: (s[1] / 24) * (1 + drift), RH: s[1] ? 92 : 60, SW: 450 * sun * (1 - s[3] / 140),
        wind: s[2] * 0.5, gust: s[2] * (1 + drift * 0.3), cloud: s[3], low: s[3] * 0.8,
      };
    });
  });
}

export async function fetchWeather(resort, now = new Date()) {
  const dates = (from, to) => Array.from({ length: to - from }, (_, k) => {
    const d = new Date(now); d.setUTCDate(d.getUTCDate() + from + k);
    return { date: d.toISOString().slice(0, 10), i: from + k };
  });
  const dz = bandsOf(resort).map((b) => b.elevation - 1500);
  const models = {};
  MODELS.forEach(({ id }, n) => {
    const bias = [0, -0.2, 0.5, 0.15, -0.6, 0.1][n];
    models[id] = dz.map((z) => hoursFor(dates(0, REACH[id] ?? FORECAST_DAYS), z, bias));
  });
  return { today: dates(0, 1)[0].date, past: dz.map((z) => hoursFor(dates(-60, 0), z, 0)), initialDepthCm: [20, 45, 80], models };
}
