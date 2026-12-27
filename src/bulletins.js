// Partes de nieve que publican las estaciones. Cada lector recibe la página y devuelve siempre el mismo formato.
// Para añadir una estación: su dirección en el catálogo (public/lib/resorts.js) y su lector aquí.
import { todayLocal, timeLocal } from '../public/lib/resorts.js';

const READERS = { 'san-isidro': readSanIsidro };

/**
 * Descarga y entiende el parte de una estación. Lo que no aparezca queda en null: no se adivina nada.
 * { date, time, open, km, kmTotal, runs, runsTotal, lifts, liftsTotal, min, max, type, quality }
 */
export async function fetchBulletin(resort, url = resort.bulletin.url, now = new Date()) {
  const { name } = resort.bulletin;
  const res = await fetch(url, {
    headers: { accept: 'text/html', 'accept-language': 'es', 'user-agent': 'Mozilla/5.0 (compatible; snow-report-reader/1.0)' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${name} respondió ${res.status}`);
  return READERS[resort.id](await res.text(), now);
}

/** Texto visible de una página, en una sola línea. */
export function pageText(html) {
  return html
    .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&[nm]dash;|&#821[12];/g, '–').replace(/&middot;|&#183;/g, '·')
    .replace(/&([aeiou])acute;/gi, (_, v) => `${v}\u0301`).replace(/&ntilde;/g, 'ñ').normalize('NFC')
    .replace(/\s+/g, ' ').trim();
}

const number = (s) => (s == null ? null : Number(s.replace(',', '.')));

/** San-Isidro.NET: «Estación abierta Polvo-Dura · Parte de las 17:25 … 10,1 km Esquiables 10/35 Pistas 7/15 Remontes 15–50 cm Espesor». */
export function readSanIsidro(html, now) {
  const text = pageText(html);
  const find = (re) => text.match(re)?.slice(1) ?? [];
  const [state] = find(/Estación (abierta|cerrada)/i);
  const [runs, runsTotal] = find(/(\d+) ?\/ ?(\d+) Pistas/i);
  const [lifts, liftsTotal] = find(/(\d+) ?\/ ?(\d+) Remontes/i);
  if (!state || runs == null || lifts == null) throw new Error('la página del parte ha cambiado y no se entiende');
  const [quality] = find(/Estación (?:abierta|cerrada) ([^·]{3,40}?) ?· ?Parte de/i);
  const [time] = find(/Parte de las (\d{1,2}:\d\d)/i);
  const [km] = find(/(\d+(?:,\d+)?) km Esquiables/i);
  const [min, max] = find(/(\d+) ?(?:–|-|a) ?(\d+) cm Espesor/i).map(number);
  const clock = time?.padStart(5, '0') ?? null;
  return {
    date: dateOf(clock, now), time: clock, open: state.toLowerCase() === 'abierta',
    km: number(km), kmTotal: null, runs: number(runs), runsTotal: number(runsTotal), lifts: number(lifts), liftsTotal: number(liftsTotal),
    min: max > 0 ? min : null, max: max > 0 ? max : null, // un 0 aquí es «sin dato», no «sin nieve»
    type: snowType(quality), quality: quality ?? null,
  };
}

/** Traduce el estado de la nieve a los tipos de la app; null si no se reconoce. */
export function snowType(text) {
  const t = (text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const has = (w) => t.includes(w);
  if (has('hielo') || has('helada') || has('muy dura') || has('costra')) return 'hielo';
  if (has('humed')) return 'humeda';
  if (has('primavera')) return 'primavera';
  if (has('polvo')) return has('dura') ? 'polvo_dura' : 'polvo';
  return has('dura') ? 'dura' : null;
}

/** El parte solo trae la hora: si aún no ha llegado hoy, es de ayer. */
export function dateOf(time, now) {
  return !time || time <= timeLocal(now) ? todayLocal(now) : todayLocal(new Date(now.getTime() - 864e5));
}
