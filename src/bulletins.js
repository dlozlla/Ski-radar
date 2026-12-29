// Partes de nieve. Cada fuente tiene su lector y todos devuelven lo mismo. Lo que la fuente no dice queda en null: no se adivina nada.
// De dónde lee cada estación está en el catálogo (public/lib/resorts.js).
//
//   date, time      día y hora local del parte
//   read            true si esa hora es la de lectura, porque la fuente no da la del parte
//   open, km, kmTotal, runs, runsTotal, lifts, liftsTotal; kmAbout, si los km son una estimación
//   min, max        espesores en cm; depthDate es su fecha cuando se sabe que es anterior a la del parte
//   reportDate      día en que la estación cambió su parte, si se sabe y es anterior a `date`
//   quality, type   la nieve, con las palabras de la fuente y con los tipos de la app
//   sectors, by     pistas y remontes abiertos por grupos, y qué son esos grupos
//   site, credits   web de la estación y fuentes que hay que citar

export const SOURCES = {
  // La estación cambia esta página a cualquier hora
  'San-Isidro.NET': {
    hours: [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
    read: async ({ bulletin: { name, url } }, env) => readSanIsidro(await (await get(name, env.BULLETIN_URL ?? url)).text()),
  },
  // Reúne los partes hacia las 8:20, 9:40 y 13:40
  LiftRadar: {
    hours: [9, 10, 14],
    async read({ bulletin: { name, id } }, env) {
      const json = async (path) => (await get(name, `${env.LIFTRADAR_URL ?? 'https://liftradar.eu'}/${path}/${id}.json`)).json().catch(() => { throw new Error(`${name} devolvió datos inesperados`); });
      const report = await json('json');
      // Ninguna estación dice de cuándo es el espesor: se busca en el historial
      const depth = report.status === 'open' && (report.snow?.valley_cm || report.snow?.mountain_cm);
      return readLiftRadar(report, depth ? await json('history') : null);
    },
  },
};

/** Descarga y entiende el parte de una estación. Devuelve null si no publica ninguno reciente. */
export const fetchBulletin = (resort, env = {}) => SOURCES[resort.bulletin.name].read(resort, env);

async function get(name, url) {
  const res = await fetch(url, {
    headers: { 'accept-language': 'es', 'user-agent': 'Mozilla/5.0 (compatible; snow-report-reader/1.0)' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${name} respondió ${res.status}`);
  return res;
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

// Tipos de nieve de LiftRadar: los que equivalen a uno de la app y los que solo se pueden nombrar
const SAME = { fresh: 'polvo', powder: 'polvo', packed: 'polvo_dura', hard: 'dura', wet: 'humeda', spring: 'primavera', crust: 'hielo' };
const NAMED = { artificial: 'Artificial', variable: 'Variable', windblown: 'Venteada', no_snow: 'Sin nieve' };
const LEVELS = { easy: 'Verdes y azules', intermediate: 'Rojas', difficult: 'Negras', ski_route: 'Itinerarios', other: 'Otras' };
const sourcesOf = (report) => (report.source_details?.conditions ?? []).filter((s) => /^https?:\/\//.test(s.url));

/**
 * Open Data Hub (Dolomitas) da el estado de los remontes en directo, y su hora es la del último cambio de su ficha:
 * no sirve para fechar el parte.
 */
const fromHub = (report) => sourcesOf(report).some((s) => s.url.includes('opendatahub.com'));

/** LiftRadar: formato documentado en https://liftradar.eu/api */
export function readLiftRadar(report, history = null) {
  const { status, snow, lifts, slopes } = report;
  if (!['open', 'closed', 'no_report'].includes(status) || !snow || !lifts || !slopes || !report.fetched_at) throw new Error('los datos de LiftRadar han cambiado y no se entienden');
  if (status === 'no_report') return null;

  // Las horas vienen en hora local, con su desfase: 2026-12-27T13:41:51+01:00
  const checked = report.status_from ?? report.fetched_at;
  const own = report.lifts_updated_at;
  const dated = status === 'open' && !fromHub(report) && own != null && Date.parse(own) <= Date.parse(checked);
  const at = dated ? own : checked;
  const date = at.slice(0, 10);
  const [min, max] = snow.valley_cm || snow.mountain_cm ? [snow.valley_cm, snow.mountain_cm] : [null, null]; // 0 y 0 es «sin dato»
  const since = history && (min ?? max) != null ? lastChange(history.runs, min, max) : null;
  const reported = !dated && !fromHub(report) ? own?.slice(0, 10) : null;
  const type = snowType(snow.condition) ?? SAME[snow.condition_type] ?? null;
  return {
    date, time: at.slice(11, 16), read: !dated, open: status === 'open',
    km: slopes.open_km_estimated ? Math.round(slopes.open_km) : slopes.open_km, kmTotal: slopes.total_km, kmAbout: slopes.open_km_estimated === true,
    runs: slopes.open, runsTotal: slopes.total, lifts: lifts.open, liftsTotal: lifts.total,
    min, max, depthDate: since && since < date ? since : null, reportDate: reported && reported < date ? reported : null,
    quality: report.country === 'es' && snow.condition ? snow.condition : NAMED[snow.condition_type] ?? null, type,
    by: 'Pistas', sectors: Object.entries(LEVELS).flatMap(([key, name]) => {
      const g = report.slopes_by_difficulty?.[key];
      return g?.total > 0 && g.open != null ? [{ name, runs: [g.open, g.total], lifts: null }] : [];
    }),
    site: /^https?:\/\//.test(report.website) ? report.website : null,
    credits: sourcesOf(report).filter((s) => s.attribution_required !== false).map((s) => ({ name: new URL(s.url).hostname.replace(/^www\./, ''), url: s.url })),
  };
}

/** Día en que el espesor tomó el valor que tiene ahora, o null si el historial aún no lo recoge. */
function lastChange({ time, valley_cm: low, mountain_cm: high }, min, max) {
  let i = time.length;
  while (i > 0 && low[i - 1] === min && high[i - 1] === max) i--;
  return time[i]?.slice(0, 10) ?? null;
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
