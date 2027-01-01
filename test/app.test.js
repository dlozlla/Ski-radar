import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextJob } from '../src/jobs.js';
import { parseHourly } from '../public/lib/openmeteo.js';
import { RESORTS, resortById, sharing, todayLocal } from '../public/lib/resorts.js';
import worker from '../src/worker.js';
import { remote } from '../public/source.js';
import { agreement } from '../public/lib/report.js';
import { readSanIsidro, readLiftRadar, snowType } from '../src/bulletins.js';
import { oldWarning } from '../public/ui/common.js';
import { stubBody } from './helpers/openmeteo-stub.js';
import { fakeD1 } from './helpers/d1.js';

const FIXTURE = readFileSync(new URL('fixtures/san-isidro.html', import.meta.url), 'utf8');
/** La página del parte con algunos textos cambiados; por defecto, con fecha de hoy. */
const page = (changes = { '27/12/2026': todayLocal().split('-').reverse().join('/') }) => Object.entries(changes).reduce((html, [from, to]) => {
  assert.equal(html.split(from).length, 2, `«${from}» debe aparecer una sola vez`);
  return html.replace(from, to);
}, FIXTURE);
/** Día a `n` días de hoy. */
const day = (n) => new Date(Date.parse(`${todayLocal()}T12:00Z`) + n * 864e5).toISOString().slice(0, 10);
const LIFT = JSON.parse(readFileSync(new URL('fixtures/liftradar.json', import.meta.url), 'utf8'));
/** Un archivo de LiftRadar con las fechas movidas para que la lectura sea de hoy. */
const lift = (path) => JSON.parse(JSON.stringify(LIFT[path]).replace(/2026-\d\d-\d\d/g, (d) => day((Date.parse(d) - Date.parse('2026-12-27')) / 864e5)));
let env; let upstream; let direct; let asked;
let jars; let device; // las cookies de cada dispositivo, y cuál se está usando

beforeEach(() => {
  env = { DB: fakeD1() };
  jars = {}; device = 'movil'; direct = 0; asked = [];
  const ok = (url) => {
    if (url.includes('open-meteo')) return new Response(stubBody(url));
    const path = url.match(/^https:\/\/liftradar\.eu\/(.+)\.json$/)?.[1];
    if (!path) return new Response(page());
    asked.push(path);
    return LIFT[path] ? Response.json(lift(path)) : new Response('<html>', { status: 404 });
  };
  upstream = { worker: ok, browser: ok };
  let inWorker = 0;
  globalThis.fetch = async (url, options = {}) => {
    if (!url.startsWith('/api/')) {
      if (inWorker) return upstream.worker(url);
      direct++; return upstream.browser(url);
    }
    inWorker++;
    try {
      const jar = jars[device] ?? {}; const cookie = Object.entries(jar).map((c) => c.join('=')).join('; ');
      const res = await worker.fetch(new Request(`https://x${url}`, { ...options, headers: { ...options.headers, cookie } }), env);
      for (const c of res.headers.getSetCookie()) jars[device] = Object.assign(jar, Object.fromEntries([c.split(';')[0].split('=')]));
      return res;
    } finally { inWorker--; }
  };
});
const limit429 = () => new Response('{"reason":"Daily API request limit exceeded"}', { status: 429 });

const SAN = ['san-isidro'];
const ids = async () => (await remote.load()).map((f) => f.id);
/** Hace algo desde otro dispositivo. */
const from = async (name, fn) => { const own = device; device = name; try { return await fn(); } finally { device = own; } };
/** Como si las últimas descargas se hubieran hecho `min` minutos antes. */
const wait = (min) => {
  const back = (...cols) => cols.map((c) => `${c} = strftime('%Y-%m-%dT%H:%M:%fZ', ${c}, '-${min} minutes')`).join();
  env.DB.raw.exec(`UPDATE followed SET ${back('history_at', 'history_tried_at', 'forecast_at', 'forecast_tried_at')}; UPDATE bulletin_checks SET ${back('bulletin_at', 'bulletin_tried_at')}`);
};

test('cada dispositivo tiene su lista: cambiarla no toca la de los demás', async () => {
  assert.deepEqual(await ids(), []); // quien llega empieza de cero
  assert.deepEqual(jars, {}); // y no se le guarda nada hasta que elige
  await remote.choose(['formigal', 'san-isidro']);
  await from('hermano', async () => {
    assert.deepEqual(await ids(), []);
    await remote.choose(['astun', 'san-isidro']);
  });
  assert.deepEqual(await ids(), ['formigal', 'san-isidro']); // en su orden
  await remote.choose(['formigal']);
  assert.deepEqual(await from('hermano', ids), ['astun', 'san-isidro']);
  await remote.choose([]);
  assert.deepEqual(await ids(), []);
  assert.deepEqual(await from('hermano', ids), ['astun', 'san-isidro']);
  await assert.rejects(remote.choose(['nope']), /desconocida/);
  await assert.rejects(remote.refresh('cerler'), /Nadie sigue/);
});

test('lo que alguien apunta a mano, o quita, vale para todos', async () => {
  await remote.choose(SAN);
  await from('hermano', () => remote.choose(SAN));
  await remote.observe('san-isidro', { date: todayLocal(), min: 100, max: 200, type: 'polvo' });
  const his = async () => (await from('hermano', () => remote.load()))[0];
  let f = await his();
  assert.deepEqual(f.observations, [{ date: todayLocal(), min: 100, max: 200, type: 'polvo' }]);
  assert.equal(f.report.models.best_match.media[0].depth, 150);
  await from('hermano', () => remote.unobserve('san-isidro', todayLocal()));
  [f] = await remote.load();
  assert.deepEqual([f.observations.length, f.report.models.best_match.cima[0].depth], [0, 50]);
});

test('lo que ya sigue alguien no se vuelve a descargar para los demás', async () => {
  let n = 0; const { worker: ok } = upstream;
  upstream.worker = (url) => { n++; return ok(url); };
  await remote.choose(SAN);
  assert.equal(n, 3); // historial, previsión y parte
  assert.deepEqual(await remote.call('followed', 'PUT', { ids: ['cerler', 'san-isidro', 'astun'] }), { missing: ['cerler', 'astun'] });
  await from('hermano', async () => {
    await remote.choose(SAN);
    const [f] = await remote.load();
    assert.deepEqual([f.live, f.bulletins.length, f.report != null], [false, 1, true]);
  });
  assert.deepEqual([n, direct], [3, 0]);
});

test('quien ya entraba con contraseña hereda la lista que había; los demás, no', async () => {
  // La base de datos como la deja la versión anterior
  env.DB.raw.exec(`CREATE TABLE followed (resort TEXT PRIMARY KEY, since TEXT NOT NULL, forecast_at TEXT, forecast_tried_at TEXT, forecast_error TEXT, history_at TEXT, history_tried_at TEXT, history_error TEXT);
    CREATE TABLE meta (key TEXT PRIMARY KEY); INSERT INTO meta VALUES ('seeded');
    INSERT INTO followed (resort, since) VALUES ('cerler', '2026-12-28T00:00:00.000Z'), ('astun', '2026-12-28T00:00:00.000Z'), ('san-isidro', '2026-12-27T00:00:00.000Z')`);
  const old = ['san-isidro', 'cerler', 'astun'];
  await from('hermano', async () => { assert.deepEqual(await ids(), []); await remote.choose(['formigal']); });
  jars.movil = { ski_session: 'abc' }; jars.portatil = { ski_session: 'abc' };
  assert.deepEqual(await ids(), old);
  await remote.choose(SAN);
  assert.deepEqual(await ids(), SAN);
  assert.deepEqual(await from('portatil', ids), old); // la suya sigue igual, aunque entre más tarde
});

test('la cookie de la lista: protegida, dura 400 días y solo se renueva de mes en mes', async () => {
  const put = async (url) => (await worker.fetch(new Request(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: ['astun', 'cerler', 'astun'] }) }), env)).headers.get('set-cookie');
  const now = Math.floor(Date.now() / 864e5);
  assert.equal(await put('https://x/api/followed'), `resorts=${now}.astun.cerler; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=34560000; Secure`);
  assert.doesNotMatch(await put('http://localhost/api/followed'), /Secure/);
  for (const [age, expected] of [[30, now - 30], [31, now]]) {
    jars.movil = { resorts: `${now - age}.astun.ya-no-existe` };
    assert.deepEqual(await ids(), ['astun']);
    assert.equal(parseInt(jars.movil.resorts), expected, `${age} días`);
  }
  Object.defineProperty(navigator, 'cookieEnabled', { value: false, configurable: true });
  await assert.rejects(remote.choose(SAN), /bloqueadas/);
  delete navigator.cookieEnabled;
});

test('si al elegir se corta la conexión a medias, la lista queda guardada y se enseña', async () => {
  const { fetch } = globalThis;
  globalThis.fetch = (url, options) => (url.endsWith('/refresh') ? Promise.reject(new TypeError('Failed to fetch')) : fetch(url, options));
  await remote.choose(SAN);
  const [f] = await remote.load();
  assert.deepEqual([f.id, f.live, f.report != null], ['san-isidro', true, true]);
});

test('si se pierde la base de datos, las listas siguen y se vuelven a descargar', async () => {
  await remote.choose(SAN);
  env.DB = fakeD1();
  const [f] = await remote.load();
  assert.deepEqual([f.id, f.live, f.report != null], ['san-isidro', true, true]); // de momento, desde el navegador
  assert.deepEqual(env.DB.raw.prepare('SELECT resort FROM followed').all().map((r) => r.resort), SAN);
});

test('pedir una descarga a mano no la repite si es reciente o acaba de fallar', async () => {
  let n = 0; const { worker: ok } = upstream;
  const count = async (min, kind) => { wait(min); n = 0; const { error } = await remote.call('followed/san-isidro/refresh', 'POST', { kind }); return [n, error]; };
  const answer = (fn) => { upstream.worker = (url) => { n++; return fn(url); }; };
  await remote.choose(SAN);
  answer(ok);
  assert.deepEqual(await count(59, 'forecast'), [0, null]);
  assert.deepEqual(await count(1, 'forecast'), [1, null]);
  assert.deepEqual(await count(0, 'history'), [1, null]);
  assert.deepEqual(await count(0, 'bulletin'), [1, null]); // el parte de San Isidro, cada 10 minutos
  assert.deepEqual(await count(9, 'bulletin'), [0, null]);
  assert.deepEqual(await count(1, 'bulletin'), [1, null]);
  wait(60); answer(limit429);
  const failed = 'Open-Meteo respondió 429: Daily API request limit exceeded';
  assert.deepEqual(await count(0, 'forecast'), [1, failed]);
  assert.deepEqual(await count(9, 'forecast'), [0, failed]); // no se insiste, y se dice por qué
  assert.deepEqual(await count(1, 'forecast'), [1, failed]);
});

test('la tarea programada descarga primero el historial y luego la previsión', async () => {
  await remote.call('followed', 'PUT', { ids: SAN });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => upstream.worker(url);
  await worker.scheduled({}, env); await worker.scheduled({}, env); await worker.scheduled({}, env);
  globalThis.fetch = originalFetch;
  const [f] = await remote.load();
  assert.equal(f.captures.length, 1);
  assert.equal(direct, 0);
  assert.equal(f.live, false);
  assert.equal(f.report.models.best_match.media.length, 15);
  assert.equal(f.report.models.meteofrance_seamless.media.length, 4);
  assert.equal(agreement(f.report.models, 'media', f.report.models.best_match.media[14].date, 14).models, 2);
  assert.equal((await remote.compare(f)).length, 1);
  assert.equal(f.bulletins.length, 1); // en la tercera pasada, el parte
});

test('el parte se lee solo, se enseña y corrige el espesor y el estado', async () => {
  await remote.choose(SAN);
  let [f] = await remote.load();
  const [b] = f.bulletins;
  assert.deepEqual([b.date, b.open, b.km, b.runs, b.runsTotal, b.lifts, b.liftsTotal, b.min, b.max, b.type, b.quality], [todayLocal(), true, 10.1, 10, 35, 7, 15, 15, 50, 'humeda', 'Húmeda']);
  const m = f.report.models.best_match;
  assert.deepEqual([m.base[0].depth, m.cima[0].depth, m.media[0].piste], [15, 50, 'humeda']);
  assert.ok(f.report.checks[b.date].cima > 50);
  // Lo apuntado a mano manda; el parte automático se conserva
  await remote.observe('san-isidro', { date: b.date, type: 'dura' });
  [f] = await remote.load();
  assert.deepEqual([f.report.models.best_match.media[0].piste, f.report.models.best_match.cima[0].depth, f.bulletins[0].type], ['dura', 50, 'humeda']);
});

test('si la página del parte falla o cambia, se avisa y se conserva el último', async () => {
  await remote.choose(SAN);
  for (const [answer, message] of [[() => new Response('<p>Rediseño</p>'), /ha cambiado/], [() => new Response('', { status: 503 }), /respondió 503/]]) {
    upstream.worker = answer; wait(11);
    assert.match((await remote.call('followed/san-isidro/refresh', 'POST', { kind: 'bulletin' })).error, message);
    const [f] = await remote.load();
    assert.match(f.bulletinError, message);
    assert.equal(f.bulletins[0].max, 50);
    assert.equal(f.error, null); // no se confunde con un fallo de la previsión
  }
  await remote.choose(['port-del-comte']);
  await assert.rejects(remote.call('followed/port-del-comte/refresh', 'POST', { kind: 'bulletin' }), /no tiene parte/);
});

test('LiftRadar: el espesor corrige desde el día en que cambió, no desde el de la lectura', async () => {
  await remote.choose(['plan-de-corones']);
  const [f] = await remote.load();
  const [b] = f.bulletins;
  assert.deepEqual([b.date, b.time, b.read, b.min, b.max, b.depthDate], [todayLocal(), '13:41', true, 15, 60, day(-6)]);
  assert.deepEqual(Object.keys(f.report.checks), [day(-6)]);
  const [base, top] = ['base', 'cima'].map((band) => f.report.trail[band].find((x) => x.date === day(-6)).depth);
  assert.ok(base >= 15 && base <= 17 && top >= 60 && top <= 62, `${base} ${top}`); // lo del parte y lo que nieva esa hora
  assert.deepEqual(asked, ['json/it/kronplatz', 'history/it/kronplatz']);
});

test('LiftRadar: un parte conjunto se lee una vez para las dos estaciones, y no se repite antes de una hora', async () => {
  await remote.choose(['formigal', 'panticosa']);
  await remote.refresh('panticosa', ['bulletin']);
  assert.deepEqual(asked, ['json/es/formigal-panticosa', 'history/es/formigal-panticosa']);
  for (const f of await remote.load()) assert.deepEqual([f.bulletins.length, f.bulletins[0].type, f.bulletins[0].depthDate, Object.keys(f.report.checks).sort()], [1, 'humeda', day(-4), [day(-4), todayLocal()]], f.id);
  wait(59);
  await remote.refresh('panticosa', ['bulletin']);
  assert.equal(asked.length, 2);
  wait(1);
  await remote.refresh('panticosa', ['bulletin']);
  assert.equal(asked.length, 4);
});

test('LiftRadar: se distingue entre no haber parte y no poder leerlo', async () => {
  upstream.worker = (url) => (url.includes('open-meteo') ? new Response(stubBody(url)) : Response.json({ ...lift('json/es/baqueira-beret'), status: 'no_report' }));
  await remote.choose(['baqueira-beret']);
  let [f] = await remote.load();
  assert.deepEqual([f.bulletins.length, f.bulletinError, f.bulletinAt != null], [0, null, true]);
  for (const [answer, message] of [[() => new Response('<html>', { status: 404 }), /LiftRadar respondió 404/], [() => new Response('<html>'), /datos inesperados/], [() => Response.json({ status: 'open' }), /han cambiado/]]) {
    upstream.worker = answer; wait(60);
    await remote.refresh('baqueira-beret', ['bulletin']);
    [f] = await remote.load();
    assert.match(f.bulletinError, message);
  }
});

test('un parte más nuevo que la previsión guardada cuenta, pero no al mirar lo que se decía antes', async () => {
  const tomorrow = new Date(Date.parse(`${todayLocal()}T12:00Z`) + 864e5).toISOString().slice(0, 10);
  upstream.worker = (url) => new Response(url.includes('open-meteo') ? stubBody(url) : page({ '27/12/2026': tomorrow.split('-').reverse().join('/') }));
  await remote.choose(SAN);
  const [f] = await remote.load();
  assert.ok(f.report.checks[tomorrow].cima > 60);
  assert.ok(f.report.models.best_match.cima[1].depth <= 52); // 50 y lo que nieva esa hora
  const [then] = await remote.compare(f);
  assert.equal(then.report.checks[tomorrow], undefined);
});

test('leer el parte de San Isidro', () => {
  const b = readSanIsidro(FIXTURE);
  assert.deepEqual({ ...b, sectors: null }, {
    date: '2026-12-27', time: '08:20', open: true, km: 10.1, kmTotal: 34, runs: 10, runsTotal: 35, lifts: 7, liftsTotal: 15,
    min: 15, max: 50, quality: 'Húmeda', type: 'humeda', sectors: null,
  });
  assert.equal(b.sectors.length, 5);
  assert.deepEqual(b.sectors[0], { name: 'Cebolledo', runs: [5, 10], lifts: [3, 4] });
  assert.deepEqual(b.sectors.at(-1), { name: 'Pistas especiales', runs: [0, 3], lifts: null });
  assert.equal(b.sectors.reduce((n, s) => n + s.runs[0], 0), b.runs);

  const closed = readSanIsidro(page({ 'Estación abierta': 'Estación cerrada', '10,1': '0,0', '10 de 35': '0 de 35', '7 de 15': '0 de 15', '50 / 15': '0 / 0', 'Húmeda': '–' }));
  assert.deepEqual([closed.open, closed.km, closed.runs, closed.lifts, closed.min, closed.max, closed.type, closed.quality], [false, 0, 0, 0, null, null, null, null]);
  assert.throws(() => readSanIsidro('<p>Estación abierta</p>'), /ha cambiado/);
  assert.throws(() => readSanIsidro(page({ 'data-modo="real"': 'data-modo="ejemplo"' })), /datos reales/);
});

test('leer un parte de LiftRadar', () => {
  const read = (id, change, history) => readLiftRadar({ ...LIFT[`json/${id}`], ...change }, history);
  const snow = (valley_cm, mountain_cm, condition = null, condition_type = null) => ({ snow: { valley_cm, mountain_cm, condition, condition_type } });
  // La estación no dice de cuándo es el parte: vale la hora de lectura, y se avisa
  assert.deepEqual(read('es/baqueira-beret'), {
    date: '2026-12-27', time: '13:41', read: true, open: true, km: 125, kmTotal: 175, kmAbout: true, runs: 94, runsTotal: 133, lifts: 34, liftsTotal: 36,
    min: 60, max: 100, depthDate: null, reportDate: null, quality: null, type: null, by: 'Pistas',
    sectors: [['Verdes y azules', [54, 55]], ['Rojas', [36, 56]], ['Negras', [4, 15]], ['Itinerarios', [0, 7]]].map(([name, runs]) => ({ name, runs, lifts: null })),
    site: 'https://www.baqueira.es', credits: [{ name: 'baqueira.es', url: 'https://www.baqueira.es/' }],
  });
  const formigal = read('es/formigal-panticosa');
  assert.deepEqual([formigal.time, formigal.read, formigal.quality, formigal.type, formigal.credits.length], ['08:48', false, 'Húmeda', 'humeda', 2]);
  assert.equal(read('es/formigal-panticosa', { lifts_updated_at: '2026-12-28T08:00:00+01:00' }).read, true); // una hora futura no puede ser
  const kept = read('es/baqueira-beret', { status_from: '2026-12-26T13:40:00+01:00' }); // falló la última lectura: los datos son de la anterior
  assert.deepEqual([kept.date, kept.time], ['2026-12-26', '13:40']);
  const closed = read('es/alto-campoo');
  assert.equal(closed.reportDate, '2026-11-09'); // la estación no ha vuelto a tocar su parte
  assert.deepEqual([formigal.reportDate, read('it/kronplatz').reportDate], [null, null]); // la hora de Open Data Hub no es la del parte
  assert.deepEqual([closed.date, closed.open, closed.km, closed.runs, closed.min, closed.max, closed.type], ['2026-12-27', false, 0, 0, null, null, null]);
  assert.equal(read('es/baqueira-beret', { status: 'no_report' }), null);
  assert.throws(() => read('es/baqueira-beret', { status: 'abierta' }), /han cambiado/);

  // Los remontes van en directo, pero el espesor es de cuando la estación lo cambió
  const kronplatz = (history) => { const b = read('it/kronplatz', {}, history); return [b.date, b.read, b.min, b.max, b.depthDate]; };
  assert.deepEqual(kronplatz(LIFT['history/it/kronplatz']), ['2026-12-27', true, 15, 60, '2026-12-21']);
  assert.deepEqual(kronplatz({ runs: { time: ['2026-12-26T08:24:08+01:00', '2026-12-27T08:24:30+01:00'], valley_cm: [10, 15], mountain_cm: [60, 60] } }).at(-1), null); // cambió hoy

  // Lo mismo en las demás estaciones
  assert.equal(read('es/baqueira-beret', {}, LIFT['history/es/baqueira-beret']).depthDate, '2026-12-23');
  assert.equal(read('es/baqueira-beret', snow(70, 110), LIFT['history/es/baqueira-beret']).depthDate, null); // el historial aún no lo recoge

  // Solo se cuenta lo que se sabe
  const known = (...args) => { const b = read('es/baqueira-beret', snow(...args)); return [b.min, b.max, b.quality, b.type]; };
  assert.deepEqual(known(0, 0), [null, null, null, null]);
  assert.deepEqual(known(null, 120), [null, 120, null, null]);
  assert.deepEqual(known(0, 60, 'Polvo-dura', 'powder'), [0, 60, 'Polvo-dura', 'polvo_dura']);
  assert.deepEqual(known(10, 60, null, 'windblown'), [10, 60, 'Venteada', null]);
  assert.deepEqual(known(10, 60, null, 'packed'), [10, 60, null, 'polvo_dura']);
  const french = readLiftRadar({ ...LIFT['json/es/baqueira-beret'], country: 'fr', ...snow(10, 60, 'Douce', 'packed') });
  assert.deepEqual([french.quality, french.type], [null, 'polvo_dura']);
});

test('se avisa de los partes viejos y de los espesores que no cambian', () => {
  const b = { date: day(0), read: true, min: 60, max: 100, depthDate: null, reportDate: null };
  assert.equal(oldWarning(b), null);
  assert.equal(oldWarning({ ...b, depthDate: day(-3) }), null);
  assert.equal(oldWarning({ ...b, depthDate: day(-6) }), 'Espesor sin cambios desde hace 6 días');
  assert.match(oldWarning({ ...b, min: null, max: null, reportDate: day(-50) }), /no actualiza su parte desde el/);
  // Si la fecha es la del parte también vale; si lo que falla es la lectura, la culpa no es de la estación
  assert.match(oldWarning({ ...b, date: day(-5), read: false }), /no actualiza/);
  assert.equal(oldWarning({ ...b, date: day(-5), read: false }, 'LiftRadar respondió 503'), null);
  assert.equal(oldWarning({ ...b, date: day(-5) }), null);
});

test('los estados de la nieve se traducen, y los desconocidos no se adivinan', () => {
  const cases = { 'Polvo-Dura': 'polvo_dura', Polvo: 'polvo', DURA: 'dura', 'Primavera': 'primavera', 'Húmeda': 'humeda', 'Muy dura': 'hielo', 'Polvo húmedo': 'humeda', 'Variable': null, '': null };
  for (const [text, type] of Object.entries(cases)) assert.equal(snowType(text), type, text);
  assert.equal(snowType(null), null);
});

test('si el servidor se queda sin cupo, el navegador pide los datos', async () => {
  upstream.worker = limit429;
  await remote.choose(SAN);
  const [f] = await remote.load();
  assert.match(f.error, /429.*limit exceeded/);
  assert.equal(f.live, true);
  assert.equal(direct, 2);
  assert.ok(f.report);
});

test('si fallan los dos se explica y la estación sigue ahí', async () => {
  upstream.worker = limit429; upstream.browser = limit429;
  await remote.choose(SAN);
  const [f] = await remote.load();
  assert.equal(f.report, null);
  assert.match(f.error, /limit exceeded/);
});

test('un parte real corrige el espesor; se valida la entrada', async () => {
  await remote.choose(SAN);
  const date = todayLocal();
  await remote.observe('san-isidro', { date, min: 100, max: 200 });
  const m = (await remote.load())[0].report.models.ecmwf_ifs025;
  assert.deepEqual([m.base[0].depth, m.media[0].depth, m.cima[0].depth], [100, 150, 200]);
  await remote.unobserve('san-isidro', date);
  assert.equal((await remote.load())[0].observations.length, 0);
  for (const bad of ['2099-01-01', day(-92), '2027-02-31x', 'ayer']) await assert.rejects(remote.observe('san-isidro', { date: bad, min: 1, max: 2 }), /fecha/, bad);
  await remote.observe('san-isidro', { date: day(-89), min: 1, max: 2 });
  await assert.rejects(remote.observe('san-isidro', { date, min: 9, max: 2 }), /espesores/);
  await assert.rejects(remote.observe('san-isidro', { date }), /Indica/);
  await assert.rejects(remote.observe('san-isidro', { date, type: 'insuficiente' }), /desconocido/);
  await remote.observe('san-isidro', { date, type: 'hielo' });
  const f = (await remote.load())[0];
  const today = f.report.models.gfs_seamless.media[0];
  assert.deepEqual([today.piste, today.reported], ['hielo', true]);
  assert.ok(f.report.checks[date].cima > 0);
});

test('nextJob: respeta plazos, espera tras un fallo y elige lo más atrasado', () => {
  const now = Date.parse('2027-01-10T12:00:00Z');
  const ago = (h) => new Date(now - h * 3600e3).toISOString();
  const row = (o) => ({ resort: 'san-isidro', history_at: ago(1), history_tried_at: ago(1), forecast_at: ago(1), forecast_tried_at: ago(1), bulletin_at: ago(0), bulletin_tried_at: ago(0), ...o });
  assert.equal(nextJob([row()], now), null);
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(7) })], now).kind, 'forecast');
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(0.5) })], now), null);
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(2) })], now).kind, 'forecast');
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(7) }), row({ resort: 'astun', history_at: ago(72), history_tried_at: ago(72) })], now).resort, 'astun');
});

test('nextJob: el parte se lee a las horas en que cada fuente trae novedades', () => {
  // Hora local, en invierno y en verano: la última lectura y si a la hora dada toca otra
  const due = (resort, last, now, zone = '+01:00') => {
    const at = (t) => new Date(`${zone === '+01:00' ? '2027-01' : '2027-04'}-${t}:00${zone}`);
    const recent = new Date(at(now) - 600e3).toISOString(); const read = last && at(last).toISOString();
    return nextJob([{ resort, history_at: recent, history_tried_at: recent, forecast_at: recent, forecast_tried_at: recent, bulletin_at: read, bulletin_tried_at: read }], at(now).getTime())?.kind === 'bulletin';
  };
  for (const [resort, last, now, expected, zone] of [
    ['san-isidro', '10T12:50', '10T13:00', true], ['san-isidro', '10T13:01', '10T13:59', false],
    ['san-isidro', '10T12:59', '10T13:00', false], ['san-isidro', '10T12:59', '10T13:09', true], // si alguien lo acaba de pedir a mano
    ['san-isidro', '10T21:02', '11T06:59', false], ['san-isidro', '10T21:02', '11T07:00', true],
    ['cerler', '10T09:03', '10T09:59', false], ['cerler', '10T09:03', '10T10:03', true], ['cerler', '10T10:03', '10T13:59', false],
    ['cerler', '10T10:03', '10T14:00', true], ['cerler', '10T14:01', '11T08:59', false], ['cerler', '10T14:01', '11T09:00', true],
    ['cerler', '10T09:40', '10T10:39', false], ['cerler', '10T09:40', '10T10:40', true], // nunca dos veces en una hora
    ['cerler', '10T10:03', '11T03:00', true], // quedó una pendiente
    ['cerler', '10T14:01', '11T08:59', false, '+02:00'], ['cerler', '10T14:01', '11T09:00', true, '+02:00'],
    ['cerler', null, '10T03:00', true], ['port-del-comte', null, '10T10:00', false],
  ]) assert.equal(due(resort, last, now, zone), expected, `${resort}: ${last} y ${now}`);
});

test('los modelos con menos alcance se recortan donde acaban sus datos', () => {
  const hs = parseHourly({ time: ['a', 'b', 'c'], temperature_2m_x: [1, 2, null], precipitation_x: [0, 0, null] }, '_x');
  assert.equal(hs.length, 2);
  assert.equal(hs[0].gust, null);
});

test('al elegir muchas estaciones se piden cinco previsiones de golpe y todos los partes; el reloj trae el resto', async () => {
  await remote.choose(RESORTS.map((r) => r.id));
  const list = await remote.load();
  assert.equal(list.length, RESORTS.length);
  assert.equal(list.filter((f) => f.report).length, 10); // 5 del servidor y 5 del navegador
  assert.equal(list.filter((f) => f.pending).length, RESORTS.length - 10);
  assert.deepEqual(list.filter((f) => !f.bulletinAt && !f.bulletinError).map((f) => f.id), ['port-del-comte']);
  assert.equal(asked.filter((x) => x === 'json/es/formigal-panticosa').length, 1);
});

test('se conservan 36 h completas y luego una captura por día, sin tocar otras estaciones', async () => {
  const { openDb } = await import('../src/db.js');
  const db = await openDb(env.DB);
  const end = Date.parse('2027-01-20T12:00:00Z');
  await db.saveWeather('astun', 'forecast', new Date(end - 20 * 864e5).toISOString(), '[]');
  for (let h = 15 * 24; h >= 0; h -= 6) await db.saveWeather('san-isidro', 'forecast', new Date(end - h * 3600e3).toISOString(), '[]');
  const all = env.DB.raw.prepare('SELECT resort, fetched_at FROM captures').all();
  const own = all.filter((c) => c.resort === 'san-isidro').map((c) => c.fetched_at);
  assert.equal(all.length - own.length, 1);
  assert.equal(own.filter((t) => t >= '2027-01-19T00:00').length, 7);
  assert.deepEqual([...new Set(own.map((t) => t.slice(0, 10)))].length, 9);
  assert.ok(own.length <= 15, String(own.length));
});

test('el catálogo es coherente', () => {
  assert.equal(new Set(RESORTS.map((r) => r.id)).size, RESORTS.length);
  for (const r of RESORTS) assert.ok(r.top > r.base && r.lat > 36 && r.lat < 47 && r.lon > -8 && r.lon < 13, r.id);
  // Solo comparten parte las que lo dicen
  for (const r of RESORTS.filter((x) => x.bulletin)) assert.equal(sharing(r).length, r.bulletin.joint ? 2 : 1, r.id);
  assert.deepEqual(RESORTS.filter((r) => !r.bulletin).map((r) => r.id), ['port-del-comte']);
  assert.equal(resortById('san-isidro').bulletin.name, 'San-Isidro.NET');
});

test('se abre a la altura media, aunque antes se hubiera mirado otra altitud', async () => {
  const store = { 'ski-radar': JSON.stringify({ band: 'cima', long: true }) };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } });
  try {
    const { ui, set, app } = await import('../public/ui/state.js?altura');
    app.render = () => {};
    assert.deepEqual([ui.band, ui.long], ['media', true]);
    set({ band: 'cima' });
    assert.equal(ui.band, 'cima');
    assert.equal(JSON.parse(store['ski-radar']).band, undefined);
    set({ date: day(1) });
    assert.equal(ui.band, 'cima'); // al cambiar de día se mantiene
    set({ resort: 'formigal' });
    assert.equal(ui.band, 'media');
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage;
  }
});
