// Responde como la API de Open-Meteo, con la meteorología inventada de la demo.
// Como servidor: node test/helpers/openmeteo-stub.js 8790
import { createServer } from 'node:http';
import { demoWeather } from '../../public/lib/demo.js';

const NAMES = { T: 'temperature_2m', P: 'precipitation', RH: 'relative_humidity_2m', SW: 'shortwave_radiation', wind: 'wind_speed_10m', gust: 'wind_gusts_10m', cloud: 'cloud_cover', low: 'cloud_cover_low' };
const r1 = (x) => Math.round(x * 10) / 10;

export function stubBody(url) {
  const q = new URL(url).searchParams;
  const elevations = q.get('elevation').split(',').map(Number);
  const w = demoWeather({ base: elevations[0], top: elevations[2] });
  const models = q.get('models')?.split(',');
  return JSON.stringify(elevations.map((elevation, b) => {
    const longest = models ? w.models.best_match[b] : [...w.past[b], ...w.models.best_match[b].slice(0, 24)];
    const hourly = { time: longest.map((h) => h.time) };
    for (const [k, name] of Object.entries(NAMES)) {
      if (!models) hourly[name] = longest.map((h) => r1(h[k]));
      else for (const m of models) hourly[`${name}_${m}`] = longest.map((_, i) => (w.models[m][b][i] ? r1(w.models[m][b][i][k]) : null));
    }
    if (!models) hourly.snow_depth = longest.map(() => 0.4);
    return { elevation, hourly };
  }));
}
if (process.argv[1] === import.meta.filename) {
  createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(stubBody(`http://x${req.url}`)); }).listen(Number(process.argv[2]), '127.0.0.1');
}
