// Traduce los registros horarios del manto a lo que quiere saber un esquiador.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const round = (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d + 0; // el + 0 evita «-0»

export const SNOW_TYPES = {
  polvo: { name: 'Polvo', quality: 95, text: 'Nieve recién caída, seca y ligera.' },
  polvo_dura: { name: 'Polvo dura', quality: 85, text: 'Base compacta con una capa fina de nieve suelta encima. La más agradecida en pista.' },
  primavera: { name: 'Primavera', quality: 68, text: 'Helada a primera hora; se va ablandando con el sol.' },
  dura: { name: 'Dura', quality: 58, text: 'Compacta y rápida. Conviene llevar los cantos afilados.' },
  humeda: { name: 'Húmeda', quality: 42, text: 'Pesada y pegajosa por temperatura alta o lluvia.' },
  hielo: { name: 'Muy dura o hielo', quality: 25, text: 'Rehelada tras lluvia o fusión, sin nieve nueva encima.' },
  venteada: { name: 'Venteada', quality: 45, text: 'Nieve movida por el viento: zonas peladas y placas.' },
  costra: { name: 'Costra', quality: 25, text: 'Capa helada sobre nieve más blanda. Difícil de esquiar.' },
  insuficiente: { name: 'Insuficiente', quality: 0, text: 'No hay espesor bastante para esquiar.' },
};
/** Estados que puede traer un parte: se refieren a las pistas. */
export const REPORT_TYPES = ['polvo', 'polvo_dura', 'dura', 'primavera', 'humeda', 'hielo'];
export const REPORT_DAYS = 90; // un parte más antiguo ya no cambia nada
export const POWDER = ['Nada', 'Poca', 'Probable', 'Alta'];

/** Estado de la nieve en pista, que se pisa cada noche. */
export function classifyPiste(c) {
  if (c.depth < 5) return 'insuficiente';
  const known = fromReport(c);
  if (known) return known;
  const nightFreeze = c.nightMin < -1;
  if (c.rainMm >= 1) return 'humeda';
  if (c.wetShare >= 0.4) return nightFreeze && c.f24 < 5 ? 'primavera' : 'humeda';
  if (c.fresh >= 10) return 'polvo';
  if (c.fresh >= 3 || c.snowSinceWet >= 8) return c.hoursSinceSnow > 144 ? 'dura' : 'polvo_dura';
  if (c.recentRain >= 2 && c.dayMax < 0) return 'hielo';
  if (c.hoursSinceWet < 96 && c.dayMax < -2) return 'hielo';
  return 'dura';
}

/**
 * Estado de pistas que se deduce del último parte. Vale mientras no cambien las cosas:
 * si nieva, llueve, funde o pasan 5 días, vuelve a mandar el cálculo (null).
 */
function fromReport({ reported: r, ...c }) {
  if (!r || r.hours > 120) return null;
  if (r.hours < 8) return r.type; // el mismo día manda el parte
  if (r.snow + 0.5 * c.snowWindow >= 3 || c.rainMm >= 1 || c.wetShare >= 0.4) return null;
  if (r.wet || r.type === 'humeda' || r.type === 'primavera') return c.dayMax < -2 ? 'hielo' : 'dura';
  if (r.type === 'polvo' || r.type === 'polvo_dura') return r.hours <= 96 ? 'polvo_dura' : 'dura';
  return r.type;
}

/** Estado de la nieve natural, sin pisar. */
export function classifyOffPiste(c) {
  if (c.depth < 30) return 'insuficiente';
  if (c.rainMm >= 1) return 'humeda';
  if (c.wetShare >= 0.4) return c.nightMin < -1 && c.f24 < 5 ? 'primavera' : 'humeda';
  if (c.windHours >= 6) return 'venteada';
  if (Math.min(c.f72, c.snowSinceWet) >= 10) return 'polvo';
  if (c.hoursSinceWet < 120 && c.snowSinceWet < 10) return 'costra';
  return c.hoursSinceSnow < 144 ? 'polvo_dura' : 'dura';
}

/** Opciones de encontrar nieve virgen: cm de nieve reciente, ponderados por antigüedad, y lo que los estropea. */
export function powderChance(c) {
  const byAge = c.f24 + 0.7 * (c.f48 - c.f24) + 0.4 * (c.f72 - c.f48);
  const cm = Math.min(byAge, c.snowSinceWet);
  let level = cm >= 25 ? 3 : cm >= 12 ? 2 : cm >= 5 ? 1 : 0;
  const why = [];
  if (level && c.depth < 30) { level = 0; why.push('falta base para salir de pista'); }
  if (level && c.windHours >= 6) { level--; why.push('el viento la habrá movido'); }
  if (level && (c.wetShare >= 0.4 || c.rainMm >= 1)) { level--; why.push('se humedece durante el día'); }
  return { level, cm: round(cm), why };
}

/** Cielo de un tramo de horas. `heavy` son los cm a partir de los que se considera nevada. */
function sky(hours, heavy) {
  const snow = sum(hours, (r) => r.snowCm); const rain = sum(hours, (r) => r.rain);
  if (snow >= 1 && Math.max(...hours.map((r) => r.gust)) >= 60) return 'ventisca';
  if (rain >= 1) return snow >= 2 ? 'mixto' : 'lluvia';
  if (snow >= heavy) return 'nevada';
  if (snow >= 1) return 'nieve_debil';
  if (mean(hours, 'low') >= 85) return 'niebla';
  const cloud = mean(hours, 'cloud');
  if (cloud == null) return 'sin_dato';
  return cloud >= 75 ? 'nublado' : cloud >= 35 ? 'intervalos' : 'sol';
}
function mean(hours, key) {
  const v = hours.map((r) => r[key]).filter((x) => x != null);
  return v.length ? sum(v, (x) => x) / v.length : null;
}

/** ECMWF da datos cada 6 h a partir de las 144 h: más allá no se puede separar noche, mañana y tarde. */
export const PART_DAYS = 6;
/**
 * La jornada va de cierre a cierre, de 18 a 18 h: lo que nieva por la noche se esquía a la mañana siguiente.
 * El icono del día solo cuenta de 9 a 17 h, así que puede hacer sol y haber mucha nieve nueva: `night` avisa de
 * que la mayor parte cae antes de las 9 h.
 */
const PARTS = [['Noche', -6, 6], ['Mañana', 6, 12], ['Tarde', 12, 18]];
const jornada = (records, start, from = -6, to = 18) => records.slice(Math.max(0, start + from), start + to);

/** Meteorología por tramos. `start` es la posición de las 00 h del día. Omite los tramos incompletos. */
function dayParts(records, start) {
  return PARTS.flatMap(([name, from, to]) => {
    const hs = jornada(records, start, from, to);
    if (hs.length < to - from || !hs.every((r) => r.known)) return [];
    const lines = hs.map((r) => r.snowLine).filter((x) => x != null);
    return [{
      name, sky: sky(hs, 4),
      tMin: round(Math.min(...hs.map((r) => r.T))), tMax: round(Math.max(...hs.map((r) => r.T))),
      chill: round(Math.min(...hs.map((r) => r.chill))),
      snow: round(sum(hs, (r) => r.snowCm), 1), rain: round(sum(hs, (r) => r.rain), 1),
      wind: round(mean(hs, 'wind')), gust: round(Math.max(...hs.map((r) => r.gust))), gustKnown: hs.some((r) => r.gustKnown),
      snowLine: lines.length ? Math.round(sum(lines, (x) => x) / lines.length / 100) * 100 : null,
    }];
  });
}

function interpolate(x, pts) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i];
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return pts.at(-1)[1];
}

/**
 * Nota de 0 a 100: 60 % nieve y 40 % tiempo, limitada por el espesor, el tipo de nieve y el viento que cierra remontes.
 * Sirve para ordenar los días y no se enseña: se ve una cara (ver `levelOf`).
 * `why` es lo que más la baja, para poder explicarla: «Día malo: mucho viento».
 */
export function rate(c, piste) {
  const { quality, name } = SNOW_TYPES[piste];
  const snow = `nieve ${name.toLowerCase()}`;
  const minus = [ // lo que quita cada cosa al tiempo
    ['mucho viento', interpolate(c.gust, [[40, 0], [60, 25], [80, 65], [100, 90]])],
    ['lluvia', Math.min(50, c.rainMm * 8)],
    ['niebla', interpolate(c.lowCloud, [[60, 0], [95, 25]])],
    ['nevada', Math.min(20, c.snowWindow * 2)],
    ['mucho frío', interpolate(-c.dayMax, [[8, 0], [18, 25]])],
  ];
  const cap = [ // de aquí no pasa la nota
    ['poco espesor', interpolate(c.depth, [[5, 0], [15, 30], [30, 60], [50, 85], [70, 100]])],
    ['mucho viento', interpolate(c.gust, [[70, 100], [90, 30], [110, 10]])],
    [snow, quality + 15], // el sol no arregla una nieve mala
  ];
  const weather = clamp(100 - sum(minus, ([, x]) => x), 0, 100);
  const lost = [...minus.map(([k, x]) => [k, 0.4 * x]), ...cap.map(([k, x]) => [k, 100 - x]), [snow, 0.6 * (100 - quality)]];
  return {
    score: Math.round(Math.min(...cap.map(([, x]) => x), 0.6 * quality + 0.4 * weather)),
    why: lost.reduce((a, b) => (b[1] > a[1] ? b : a))[0],
  };
}

/** Cómo es un día según su nota: 0 malo, 1 regular, 2 bueno. */
export const levelOf = (score) => (score >= 65 ? 2 : score >= 45 ? 1 : 0);

/** Resume cada jornada desde `from`. `records` debe incluir horas previas para mirar atrás. */
export function summarizeDays(records, from) {
  const index = new Map();
  records.forEach((r, i) => {
    const d = r.time.slice(0, 10);
    if (d >= from) (index.get(d) ?? index.set(d, []).get(d)).push(i);
  });
  const days = [];
  for (const [date, ids] of index) {
    const day = ids.map((i) => records[i]);
    const span = jornada(records, ids[0]);
    const snow = sum(span, (r) => r.snowCm); const early = sum(jornada(records, ids[0], -6, 9), (r) => r.snowCm);
    const win = day.filter((r) => { const h = +r.time.slice(11, 13); return h >= 9 && h <= 16; });
    // Solo días con datos completos: nunca se rellena lo que el modelo no da (22 h por el cambio de hora)
    if (win.length < 8 || day.length < 22 || ![...day, ...span].every((r) => r.known)) continue;
    const i10 = ids.find((i) => records[i].time.endsWith('T10:00'));
    const at = records[i10];
    const before = (h) => records.slice(Math.max(0, i10 - h), i10);
    const night = before(12);
    const lows = win.filter((r) => r.low != null);
    const c = {
      depth: at.depth, f24: at.f24, f48: at.f48, f72: at.f72,
      snowSinceWet: at.snowSinceWet, hoursSinceWet: at.hoursSinceWet, hoursSinceSnow: at.hoursSinceSnow,
      reported: at.reported,
      snowWindow: sum(win, (r) => r.snowCm),
      rainMm: sum(win, (r) => r.rain), recentRain: sum(before(48), (r) => r.rain),
      wetShare: win.filter((r) => r.wet).length / win.length,
      nightMin: Math.min(...night.map((r) => r.T), at.T),
      dayMax: Math.max(...win.map((r) => r.T)),
      gust: Math.max(...win.map((r) => r.gust)),
      wind: sum(win, (r) => r.wind) / win.length,
      lowCloud: lows.length ? sum(lows, (r) => r.low) / lows.length : 0,
      // Una buena nevada en las últimas 24 h tapa lo que hizo el viento antes
      gustKnown: win.some((r) => r.gustKnown), sunKnown: win.some((r) => r.sun),
      windHours: before(at.f24 >= 8 ? 24 : 48).filter((r) => r.gust >= 45 && r.T < 1 && r.f72 > 3).length,
    };
    // Nieve suelta esquiable: la de las últimas 24 h y la que cae antes de media jornada
    c.fresh = Math.min(c.snowSinceWet, c.f24) + 0.5 * c.snowWindow;
    const piste = classifyPiste(c);
    const off = classifyOffPiste(c);
    const powder = powderChance(c);
    days.push({
      date,
      sky: sky(win, 6),
      parts: days.length < PART_DAYS ? dayParts(records, ids[0]) : [],
      reported: at.reported?.hours === 0 && at.reported.type === piste,
      tMin: round(Math.min(...span.map((r) => r.T))), tMax: round(Math.max(...span.map((r) => r.T))),
      wind: round(c.wind), gust: round(c.gust), gustKnown: c.gustKnown, rain: round(sum(span, (r) => r.rain), 1),
      snow: round(snow, 1), night: snow >= 1 && early >= 0.7 * snow, fresh24: round(c.f24), fresh72: round(c.f72), depth: round(c.depth),
      piste, off, powder, ...rate(c, piste),
      notes: notes(c),
    });
  }
  return days;
}

function notes(c) {
  const n = [];
  if (!c.gustKnown) n.push('Este modelo no da rachas: están estimadas a partir del viento medio.');
  if (!c.sunKnown) n.push('Este modelo no da radiación solar: la fusión puede quedarse corta.');
  if (c.gust >= 70) n.push(`Rachas de ${round(c.gust)} km/h: es probable que cierren remontes.`);
  else if (c.gust >= 55) n.push(`Rachas de ${round(c.gust)} km/h: puede haber remontes cerrados en la parte alta.`);
  if (c.lowCloud >= 85) n.push('Nube baja: mala visibilidad.');
  if (c.rainMm >= 1) n.push(`Lluvia en horario de esquí (${String(round(c.rainMm, 1)).replace('.', ',')} mm).`);
  if (c.wetShare >= 0.4 && c.rainMm < 1) n.push(c.nightMin < -1 ? 'Rehiela de noche y ablanda de día: mejor a media mañana.' : 'No rehiela de noche: nieve blanda todo el día.');
  if (c.dayMax < -8) n.push('Mucho frío durante toda la jornada.');
  if (c.depth >= 5 && c.depth < 30) n.push('Poco espesor: pueden asomar piedras y haber pistas cerradas.');
  if (c.f72 >= 20 || (c.f72 >= 10 && c.windHours >= 6)) n.push('Nieve reciente acumulada: consulta el boletín de aludes antes de salir de pista.');
  return n;
}
