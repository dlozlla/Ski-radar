// Partes de nieve que publican las estaciones. Cada lector recibe la página y devuelve siempre el mismo formato.
// Para añadir una estación: su dirección en el catálogo (public/lib/resorts.js) y su lector aquí.

const READERS = { 'san-isidro': readSanIsidro };

/**
 * Descarga y entiende el parte de una estación. Lo que no aparezca queda en null: no se adivina nada.
 * { date, time, open, km, kmTotal, runs, runsTotal, lifts, liftsTotal, min, max, quality, type, sectors }
 */
export async function fetchBulletin(resort, url = resort.bulletin.url) {
  const { name } = resort.bulletin;
  const res = await fetch(url, {
    headers: { accept: 'text/html', 'accept-language': 'es', 'user-agent': 'Mozilla/5.0 (compatible; snow-report-reader/1.0)' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${name} respondió ${res.status}`);
  return READERS[resort.id](await res.text());
}

const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const numbers = (text) => (text.match(/\d+(?:,\d+)?/g) ?? []).map((x) => Number(x.replace(',', '.')));

/** San-Isidro.NET marca cada dato de su página con un atributo `data-si-parte-…`. */
export function readSanIsidro(html) {
  const card = (name) => plain(html.match(new RegExp(`data-si-parte-card="${name}"[^]*?<dd[^>]*>([^]*?)</dd>`))?.[1] ?? '');
  const [, day, month, year, time] = html.match(/data-si-parte-act>[^<]*?(\d{1,2})\/(\d{1,2})\/(\d{4})(?: a las (\d{1,2}:\d\d))?/) ?? [];
  const [runs, runsTotal] = numbers(card('pistas'));
  const [lifts, liftsTotal] = numbers(card('remontes'));
  if (!day || runsTotal == null || liftsTotal == null) throw new Error('la página del parte ha cambiado y no se entiende');
  if (/data-modo="(?!real")/.test(html)) throw new Error('la página no muestra datos reales en este momento');

  const state = card('estacion').toLowerCase();
  const [km = null, kmTotal = null] = numbers(card('area'));
  const depths = numbers(card('espesor')); // máximo y mínimo
  const known = depths.length === 2 && Math.max(...depths) > 0; // un 0 aquí es «sin dato», no «sin nieve»
  const quality = card('calidad');
  const sectors = new Map();
  for (const [, kind, title, open, total] of html.matchAll(/id="si-parte-(pistas|remontes)-[^"]*">([^<]+)<\/h3>\s*<p[^>]*data-si-parte-recuento>(\d+) de (\d+)/g)) {
    const name = title.replace(/^Sector /, '');
    sectors.set(name, { ...(sectors.get(name) ?? { name, runs: null, lifts: null }), [kind === 'pistas' ? 'runs' : 'lifts']: [Number(open), Number(total)] });
  }
  return {
    date: `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`, time: time?.padStart(5, '0') ?? null,
    open: state.includes('cerrad') ? false : state.includes('abiert') ? true : null,
    km, kmTotal, runs, runsTotal, lifts, liftsTotal,
    min: known ? Math.min(...depths) : null, max: known ? Math.max(...depths) : null,
    quality: /\p{L}/u.test(quality) ? quality : null, type: snowType(quality),
    sectors: [...sectors.values()],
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
