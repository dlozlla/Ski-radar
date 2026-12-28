import { MODELS, AUTO } from './models.js';
import { bandsOf } from './openmeteo.js';
import { createPack, clonePack, simulate } from './snow.js';
import { summarizeDays } from './conditions.js';

const WIND_FACTOR = { base: 1, media: 1.15, cima: 1.3 };
const LOOKBACK_H = 168;

/**
 * Qué se puede decir según la antelación (0 = hoy):
 * 0 detalle: hasta 7 días. ECMWF deja de dar datos horarios hacia el sexto.
 * 1 tendencia: días 8 a 10. Solo quedan los modelos globales; se enseñan horquillas.
 * 2 muy incierto: días 11 a 15. Solo ECMWF y GFS; oculto salvo que se pida.
 */
export const TIERS = [{ name: 'Previsión', days: 7 }, { name: 'Tendencia', days: 10 }, { name: 'Muy incierto', days: 15 }];
export const tierOf = (lead) => (lead < TIERS[0].days ? 0 : lead < TIERS[1].days ? 1 : 2);

/** Si un parte trae algún espesor. Puede faltar el mínimo o el máximo. */
export const hasDepth = (b) => (b?.min ?? b?.max) != null;

/**
 * Un parte por día, con cada espesor en su fecha: lo apuntado a mano manda, y el automático completa lo que falte.
 * `bulletins` va del más nuevo al más antiguo.
 */
export function mergeBulletins(bulletins = [], observations = []) {
  const days = new Map();
  const add = (date, known) => days.set(date, { date, min: null, max: null, type: null, ...days.get(date), ...known });
  for (const { date, depthDate, min, max, type } of [...bulletins.toReversed(), ...observations]) {
    if (hasDepth({ min, max })) add(depthDate ?? date, { min, max }); // van juntos: no se mezclan los de dos partes
    if (type) add(date, { type });
  }
  return [...days.values()];
}

const observedFor = (band, observations) => Object.fromEntries(observations.map((o) => [o.date, {
  depth: band === 'base' ? o.min : band === 'cima' ? o.max : o.min == null || o.max == null ? null : (o.min + o.max) / 2,
  type: o.type,
}]));

/** Calcula el informe completo: cada modelo × altitud × día, más el grado de acuerdo entre modelos. */
export function buildReport(resort, weather, observations = []) {
  const bands = bandsOf(resort);
  const models = {};
  const checks = {}; // fecha -> espesor que calculaba la app antes de cada corrección
  const trail = {}; // espesor de los últimos 7 días, ya corregido
  bands.forEach((band, b) => {
    const opts = { observed: observedFor(band.id, observations), windFactor: WIND_FACTOR[band.id], elevation: band.elevation };
    const onObserved = (date, cm) => { (checks[date] ??= {})[band.id] = cm; };
    const pack = createPack(weather.initialDepthCm[b]);
    const past = simulate(pack, weather.past[b], { ...opts, onObserved }).slice(-LOOKBACK_H);
    trail[band.id] = past.filter((r) => r.time.endsWith('T10:00')).map((r) => ({ date: r.time.slice(0, 10), depth: Math.round(r.depth) }));
    for (const { id } of MODELS) {
      if (!weather.models[id]) continue;
      const future = simulate(clonePack(pack), weather.models[id][b], id === AUTO ? { ...opts, onObserved } : opts);
      (models[id] ??= {})[band.id] = summarizeDays([...past, ...future], weather.today);
    }
  });
  const consensus = Object.fromEntries(bands.map((b) => [b.id, agreement(models, b.id)]));
  return { today: weather.today, bands, models, consensus, checks, trail };
}

/**
 * Compara los modelos día a día: entre qué valores se mueven la nieve nueva y la nota, y en `split`, en cuál no coinciden.
 * Cuenta como desacuerdo lo que cambia los planes: 30 puntos de nota, o 10 cm de nieve si el modelo que menos da
 * no llega a un tercio del que más (entre 15 y 30 cm, el plan es el mismo).
 */
export function agreement(models, band) {
  const dates = [...new Set(Object.values(models).flatMap((m) => m[band].map((d) => d.date)))].sort();
  return dates.map((date, lead) => {
    const days = Object.entries(models).map(([id, m]) => [id, m[band].find((d) => d.date === date)]).filter(([, d]) => d);
    const range = (key) => [Math.min, Math.max].map((f) => Math.round(f(...days.map(([, d]) => d[key]))));
    const snow = range('snow'); const score = range('score');
    const [dSnow, dScore] = [snow, score].map(([a, b]) => b - a);
    const split = { snow: dSnow >= 10 && snow[0] < snow[1] / 3, score: dScore >= 30 };
    const own = days.filter(([id]) => id !== AUTO).length; // «Automático» no es una opinión más: mezcla las otras
    const points = 100 - 4.5 * lead - 1.5 * (dSnow + dScore) - (own < 2 ? 10 : 0); // desde el octavo día no pasa de 70
    const low = split.snow || split.score || tierOf(lead) === 2;
    return { date, models: own, snow, score, split, confidence: low ? 'baja' : points > 70 ? 'alta' : 'media' };
  });
}
