import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextJob } from '../src/jobs.js';
import { parseHourly } from '../public/lib/openmeteo.js';
import { RESORTS, todayLocal } from '../public/lib/resorts.js';
import worker from '../src/worker.js';
import { remote, LoginNeeded } from '../public/source.js';
import { readSanIsidro, snowType } from '../src/bulletins.js';
import { stubBody } from './helpers/openmeteo-stub.js';
import { fakeD1 } from './helpers/d1.js';

const PASSWORD = 'una-contraseña-de-prueba';
const FIXTURE = readFileSync(new URL('fixtures/san-isidro.html', import.meta.url), 'utf8');
/** La página del parte con algunos textos cambiados; por defecto, con fecha de hoy. */
const page = (changes = { '27/12/2026': todayLocal().split('-').reverse().join('/') }) => Object.entries(changes).reduce((html, [from, to]) => {
  assert.equal(html.split(from).length, 2, `«${from}» debe aparecer una sola vez`);
  return html.replace(from, to);
}, FIXTURE);
let env; let cookie; let upstream; let direct;

beforeEach(() => {
  env = { DB: fakeD1(), APP_PASSWORD: PASSWORD };
  cookie = ''; direct = 0;
  const ok = (url) => new Response(url.includes('open-meteo') ? stubBody(url) : page());
  upstream = { worker: ok, browser: ok };
  let inWorker = 0;
  globalThis.fetch = async (url, options = {}) => {
    if (!url.startsWith('/api/')) {
      if (inWorker) return upstream.worker(url);
      direct++; return upstream.browser(url);
    }
    inWorker++;
    try {
      const res = await worker.fetch(new Request(`https://x${url}`, { ...options, headers: { ...options.headers, cookie } }), env);
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return res;
    } finally { inWorker--; }
  };
});
const limit429 = () => new Response('{"reason":"Daily API request limit exceeded"}', { status: 429 });

test('sin sesión no se ve nada, y la contraseña errónea no entra', async () => {
  await assert.rejects(remote.load(), LoginNeeded);
  await assert.rejects(remote.login('otra'), /incorrecta/);
  cookie = 'ski_session=falso';
  await assert.rejects(remote.load(), LoginNeeded);
  await remote.login(PASSWORD);
  assert.equal((await remote.load())[0].id, 'san-isidro');
  await remote.logout();
  await assert.rejects(remote.load(), LoginNeeded);
});

test('sin contraseña configurada la app se cierra, no se abre', async () => {
  delete env.APP_PASSWORD;
  await assert.rejects(remote.load(), /APP_PASSWORD/);
});

test('la cookie de sesión está protegida', async () => {
  const res = await worker.fetch(new Request('https://x/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) }), env);
  assert.match(res.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; .*Secure/);
});

test('la tarea programada descarga primero el historial y luego la previsión', async () => {
  await remote.login(PASSWORD);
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
  assert.equal(f.report.consensus.media[14].models, 2);
  assert.equal((await remote.compare(f)).length, 1);
  assert.equal(f.bulletins.length, 1); // en la tercera pasada, el parte
});

test('el parte se lee solo, se enseña y corrige el espesor y el estado', async () => {
  await remote.login(PASSWORD);
  await remote.refresh('san-isidro');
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
  await remote.login(PASSWORD);
  await remote.refresh('san-isidro');
  for (const [answer, message] of [[() => new Response('<p>Rediseño</p>'), /ha cambiado/], [() => new Response('', { status: 503 }), /respondió 503/]]) {
    upstream.worker = answer;
    assert.match((await remote.call('followed/san-isidro/refresh', 'POST', { kind: 'bulletin' })).error, message);
    const [f] = await remote.load();
    assert.match(f.bulletinError, message);
    assert.equal(f.bulletins[0].max, 50);
    assert.equal(f.error, null); // no se confunde con un fallo de la previsión
  }
  await remote.follow(['formigal']);
  await assert.rejects(remote.call('followed/formigal/refresh', 'POST', { kind: 'bulletin' }), /no tiene parte/);
});

test('un parte más nuevo que la previsión guardada cuenta, pero no al mirar lo que se decía antes', async () => {
  const tomorrow = new Date(Date.parse(`${todayLocal()}T12:00Z`) + 864e5).toISOString().slice(0, 10);
  upstream.worker = (url) => new Response(url.includes('open-meteo') ? stubBody(url) : page({ '27/12/2026': tomorrow.split('-').reverse().join('/') }));
  await remote.login(PASSWORD);
  await remote.refresh('san-isidro');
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

test('los estados de la nieve se traducen, y los desconocidos no se adivinan', () => {
  const cases = { 'Polvo-Dura': 'polvo_dura', Polvo: 'polvo', DURA: 'dura', 'Primavera': 'primavera', 'Húmeda': 'humeda', 'Muy dura': 'hielo', 'Polvo húmedo': 'humeda', 'Variable': null, '': null };
  for (const [text, type] of Object.entries(cases)) assert.equal(snowType(text), type, text);
  assert.equal(snowType(null), null);
});

test('seguir y dejar de seguir', async () => {
  await remote.login(PASSWORD);
  await remote.follow(['formigal']);
  assert.deepEqual((await remote.load()).map((f) => f.id), ['san-isidro', 'formigal']);
  await remote.unfollow('formigal');
  assert.equal((await remote.load()).length, 1);
  await assert.rejects(remote.follow(['nope']), /desconocida/);
  await assert.rejects(remote.refresh('formigal'), /No sigues/);
});

test('si el servidor se queda sin cupo, el navegador pide los datos', async () => {
  upstream.worker = limit429;
  await remote.login(PASSWORD);
  await remote.refresh('san-isidro');
  const [f] = await remote.load();
  assert.match(f.error, /429.*limit exceeded/);
  assert.equal(f.live, true);
  assert.equal(direct, 2);
  assert.ok(f.report);
});

test('si fallan los dos se explica y la estación sigue ahí', async () => {
  upstream.worker = limit429; upstream.browser = limit429;
  await remote.login(PASSWORD);
  const [f] = await remote.load();
  assert.equal(f.report, null);
  assert.match(f.error, /limit exceeded/);
});

test('un parte real corrige el espesor; se valida la entrada', async () => {
  await remote.login(PASSWORD);
  await remote.refresh('san-isidro');
  const date = todayLocal();
  await remote.observe('san-isidro', { date, min: 100, max: 200 });
  const m = (await remote.load())[0].report.models.ecmwf_ifs025;
  assert.deepEqual([m.base[0].depth, m.media[0].depth, m.cima[0].depth], [100, 150, 200]);
  await remote.unobserve('san-isidro', date);
  assert.equal((await remote.load())[0].observations.length, 0);
  await assert.rejects(remote.observe('san-isidro', { date: '2099-01-01', min: 1, max: 2 }), /fecha/);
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
  const row = (o) => ({ resort: 'san-isidro', history_at: ago(1), history_tried_at: ago(1), forecast_at: ago(1), forecast_tried_at: ago(1), bulletin_at: ago(0.5), bulletin_tried_at: ago(0.5), ...o });
  assert.equal(nextJob([row()], now), null);
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(7) })], now).kind, 'forecast');
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(0.5) })], now), null);
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(2) })], now).kind, 'forecast');
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(7) }), row({ resort: 'astun', history_at: ago(72), history_tried_at: ago(72) })], now).resort, 'astun');
});

test('nextJob: el parte, cada hora y de día, y solo donde hay de dónde leerlo', () => {
  const at = (t) => Date.parse(`2027-01-10T${t}:00Z`);
  const row = (resort, now, bulletin) => { const t = new Date(now - 600e3).toISOString(); return { resort, history_at: t, history_tried_at: t, forecast_at: t, forecast_tried_at: t, bulletin_at: bulletin, bulletin_tried_at: bulletin }; };
  const noon = at('12:00'); const night = at('23:00');
  assert.equal(nextJob([row('san-isidro', noon, '2027-01-10T10:59:00.000Z')], noon).kind, 'bulletin');
  assert.equal(nextJob([row('san-isidro', noon, '2027-01-10T11:30:00.000Z')], noon), null);
  assert.equal(nextJob([row('san-isidro', night, '2027-01-10T19:00:00.000Z')], night), null);
  assert.equal(nextJob([row('san-isidro', night, null)], night).kind, 'bulletin'); // el primero no espera
  assert.equal(nextJob([row('formigal', noon, null)], noon), null);
});

test('los modelos con menos alcance se recortan donde acaban sus datos', () => {
  const hs = parseHourly({ time: ['a', 'b', 'c'], temperature_2m_x: [1, 2, null], precipitation_x: [0, 0, null] }, '_x');
  assert.equal(hs.length, 2);
  assert.equal(hs[0].gust, null);
});

test('al seguir muchas estaciones solo se piden cinco de golpe; el reloj trae el resto', async () => {
  await remote.login(PASSWORD);
  await remote.follow(RESORTS.map((r) => r.id));
  const list = await remote.load();
  assert.equal(list.length, RESORTS.length);
  assert.equal(list.filter((f) => f.report).length, 10); // 5 del servidor y 5 del navegador
  assert.equal(list.filter((f) => f.pending).length, RESORTS.length - 10);
});

test('se conservan 36 h completas y luego una captura por día, sin tocar otras estaciones', async () => {
  const { openDb } = await import('../src/db.js');
  const db = await openDb(env.DB);
  const end = Date.parse('2027-01-20T12:00:00Z');
  await db.saveWeather('astun', 'forecast', new Date(end - 20 * 864e5).toISOString(), '[]');
  for (let h = 15 * 24; h >= 0; h -= 6) await db.saveWeather('san-isidro', 'forecast', new Date(end - h * 3600e3).toISOString(), '[]');
  const all = await db.captures();
  const own = all.filter((c) => c.resort === 'san-isidro').map((c) => c.fetched_at);
  assert.equal(all.length - own.length, 1);
  assert.equal(own.filter((t) => t >= '2027-01-19T00:00').length, 7);
  assert.deepEqual([...new Set(own.map((t) => t.slice(0, 10)))].length, 9);
  assert.ok(own.length <= 15, String(own.length));
});

test('el catálogo es coherente', () => {
  assert.equal(new Set(RESORTS.map((r) => r.id)).size, RESORTS.length);
  for (const r of RESORTS) assert.ok(r.top > r.base && r.lat > 36 && r.lat < 47 && r.lon > -8 && r.lon < 13, r.id);
});
