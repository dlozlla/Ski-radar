import { MODELS, AUTO } from './models.js';
import { bandsOf } from './openmeteo.js';
import { createPack, clonePack, simulate } from './snow.js';
import { summarizeDays, levelOf } from './conditions.js';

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
 * Si un parte dice desde cuándo se repite su espesor, los de los días intermedios son el mismo dato y no cuentan como medidas nuevas.
 * `bulletins` va del más nuevo al más antiguo.
 */
export function mergeBulletins(bulletins = [], observations = []) {
  const days = new Map();
  const add = (date, known) => days.set(date, { date, min: null, max: null, type: null, ...days.get(date), ...known });
  for (const { date, depthDate, min, max, type } of [...bulletins.toReversed(), ...observations]) {
    if (depthDate) for (const d of days.values()) if (d.date > depthDate && d.date <= date) d.type ? add(d.date, { min: null, max: null }) : days.delete(d.date);
    if (hasDepth({ min, max })) add(depthDate ?? date, { min, max }); // van juntos: no se mezclan los de dos partes
    if (type) add(date, { type });
  }
  return [...days.values()];
}

const observedFor = (band, observations) => Object.fromEntries(observations.map((o) => [o.date, {
  depth: band === 'base' ? o.min : band === 'cima' ? o.max : o.min == null || o.max == null ? null : (o.min + o.max) / 2,
  type: o.type,
}]));

/** Calcula el informe completo: cada modelo × altitud × día. */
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
  return { today: weather.today, bands, models, checks, trail };
}

/** Cuánto tienen que apartarse dos modelos para que cambien los planes. Entre 15 y 30 cm de nieve, o entre dos notas de día bueno, el plan es el mismo. */
const APART = {
  snow: (a, b) => Math.abs(a - b) >= 10 && Math.min(a, b) < Math.max(a, b) / 3,
  score: (a, b) => Math.abs(a - b) >= 30 && levelOf(a) !== levelOf(b),
};

/**
 * Compara el modelo que se está viendo (`shown`) con los demás, un día: entre qué valores se mueven la nieve nueva y la nota
 * y, en `split`, cuál de las dos está en duda. Lo está si se apartan al menos dos: uno suelto se sale a menudo.
 */
export function agreement(models, band, date, lead, shown = AUTO) {
  const days = Object.entries(models).map(([id, m]) => [id, m[band].find((d) => d.date === date)]).filter(([, d]) => d);
  const own = days.filter(([id]) => id !== AUTO); // «Automático» no es una opinión más: mezcla las otras
  const seen = days.find(([id]) => id === shown)?.[1];
  const values = (list, key) => list.map(([, d]) => Math.round(d[key]));
  const range = (key) => [Math.min(...values(days, key)), Math.max(...values(days, key))];
  const inDoubt = (key) => seen != null && values(own, key).filter((x) => APART[key](x, Math.round(seen[key]))).length > 1;
  const snow = range('snow'); const score = range('score');
  const split = { snow: inDoubt('snow'), score: inDoubt('score') };
  const points = 100 - 4.5 * lead - 1.5 * (snow[1] - snow[0] + score[1] - score[0]) - (own.length < 2 ? 10 : 0); // desde el octavo día no pasa de 70
  const low = split.snow || split.score || tierOf(lead) === 2;
  return { models: own.length, snow, score, split, confidence: low ? 'baja' : points > 70 ? 'alta' : 'media' };
}
