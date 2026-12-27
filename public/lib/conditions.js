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
export const POWDER = ['Nada', 'Poca', 'Probable', 'Alta'];

/** Estado de la nieve en pista, que se pisa cada noche. */
export function classifyPiste(c) {
  if (c.depth < 5) return 'insuficiente';
  const nightFreeze = c.nightMin < -1;
  if (c.rainMm >= 1) return 'humeda';
  if (c.wetShare >= 0.4) return nightFreeze && c.f24 < 5 ? 'primavera' : 'humeda';
  if (c.fresh >= 10) return 'polvo';
  if (c.fresh >= 3 || c.snowSinceWet >= 8) return c.hoursSinceSnow > 144 ? 'dura' : 'polvo_dura';
  if (c.recentRain >= 2 && c.dayMax < 0) return 'hielo';
  if (c.hoursSinceWet < 96 && c.dayMax < -2) return 'hielo';
  return 'dura';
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

function sky(day, c) {
  if (c.snowDay >= 1 && c.gust >= 60) return 'ventisca';
  if (c.rainMm >= 1 && c.snowDay >= 2) return 'mixto';
  if (c.rainMm >= 1) return 'lluvia';
  if (c.snowDay >= 10) return 'nevada';
  if (c.snowDay >= 1) return 'nieve_debil';
  const known = day.filter((r) => r.cloud != null);
  if (c.lowCloud >= 85) return 'niebla';
  if (!known.length) return 'sin_dato';
  const cloud = sum(known, (r) => r.cloud) / known.length;
  return cloud >= 75 ? 'nublado' : cloud >= 35 ? 'intervalos' : 'sol';
}

function interpolate(x, pts) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i];
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return pts.at(-1)[1];
}

/** Nota de 0 a 100: 60 % nieve y 40 % tiempo, limitada por el espesor, el tipo de nieve y el viento que cierra remontes. */
export function score(c, piste) {
  let weather = 100;
  weather -= interpolate(c.gust, [[40, 0], [60, 25], [80, 65], [100, 90]]);
  weather -= Math.min(50, c.rainMm * 8);
  weather -= interpolate(c.lowCloud, [[60, 0], [95, 25]]);
  weather -= Math.min(20, c.snowWindow * 2);
  weather -= interpolate(-c.dayMax, [[8, 0], [18, 25]]);
  weather = clamp(weather, 0, 100);
  const cap = Math.min(
    interpolate(c.depth, [[5, 0], [15, 30], [30, 60], [50, 85], [70, 100]]),
    interpolate(c.gust, [[70, 100], [90, 30], [110, 10]]),
    SNOW_TYPES[piste].quality + 15, // el sol no arregla una nieve mala
  );
  return Math.round(Math.min(cap, 0.6 * SNOW_TYPES[piste].quality + 0.4 * weather));
}

/** Resume cada día desde `from`. `records` debe incluir horas previas para mirar atrás. */
export function summarizeDays(records, from) {
  const index = new Map();
  records.forEach((r, i) => {
    const d = r.time.slice(0, 10);
    if (d >= from) (index.get(d) ?? index.set(d, []).get(d)).push(i);
  });
  const days = [];
  for (const [date, ids] of index) {
    const day = ids.map((i) => records[i]);
    const win = day.filter((r) => { const h = +r.time.slice(11, 13); return h >= 9 && h <= 16; });
    // Solo días con datos completos: nunca se rellena lo que el modelo no da (22 h por el cambio de hora)
    if (win.length < 8 || day.length < 22 || !day.every((r) => r.known)) continue;
    const i10 = ids.find((i) => records[i].time.endsWith('T10:00'));
    const at = records[i10];
    const before = (h) => records.slice(Math.max(0, i10 - h), i10);
    const night = before(12);
    const lows = win.filter((r) => r.low != null);
    const c = {
      depth: at.depth, f24: at.f24, f48: at.f48, f72: at.f72,
      snowSinceWet: at.snowSinceWet, hoursSinceWet: at.hoursSinceWet, hoursSinceSnow: at.hoursSinceSnow,
      snowDay: sum(day, (r) => r.snowCm), snowWindow: sum(win, (r) => r.snowCm),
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
      sky: sky(win, c),
      tMin: round(Math.min(...day.map((r) => r.T))), tMax: round(Math.max(...day.map((r) => r.T))),
      wind: round(c.wind), gust: round(c.gust), gustKnown: c.gustKnown, rain: round(sum(day, (r) => r.rain), 1),
      snow: round(c.snowDay, 1), fresh24: round(c.f24), fresh72: round(c.f72), depth: round(c.depth),
      piste, off, powder, score: score(c, piste),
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
  if (c.rainMm >= 1) n.push(`Lluvia en horario de esquí (${round(c.rainMm, 1)} mm).`);
  if (c.wetShare >= 0.4 && c.rainMm < 1) n.push(c.nightMin < -1 ? 'Rehiela de noche y ablanda de día: mejor a media mañana.' : 'No rehiela de noche: nieve blanda todo el día.');
  if (c.dayMax < -8) n.push('Mucho frío durante toda la jornada.');
  if (c.depth >= 5 && c.depth < 30) n.push('Poco espesor: pueden asomar piedras y haber pistas cerradas.');
  if (c.f72 >= 20 || (c.f72 >= 10 && c.windHours >= 6)) n.push('Nieve reciente acumulada: consulta el boletín de aludes antes de salir de pista.');
  return n;
}
