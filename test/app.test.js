import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { nextJob } from '../src/jobs.js';
import { parseHourly } from '../public/lib/openmeteo.js';
import { RESORTS, todayLocal } from '../public/lib/resorts.js';
import worker from '../src/worker.js';
import { remote, LoginNeeded } from '../public/source.js';
import { stubBody } from './helpers/openmeteo-stub.js';
import { fakeD1 } from './helpers/d1.js';

const PASSWORD = 'una-contraseña-de-prueba';
let env; let cookie; let upstream; let direct;

beforeEach(() => {
  env = { DB: fakeD1(), APP_PASSWORD: PASSWORD };
  cookie = ''; direct = 0;
  const ok = (url) => new Response(stubBody(url));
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
  const row = (o) => ({ resort: 'san-isidro', history_at: ago(1), history_tried_at: ago(1), forecast_at: ago(1), forecast_tried_at: ago(1), ...o });
  assert.equal(nextJob([row()], now), null);
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(7) })], now).kind, 'forecast');
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(0.5) })], now), null);
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(2) })], now).kind, 'forecast');
  assert.equal(nextJob([row({ forecast_at: ago(7), forecast_tried_at: ago(7) }), row({ resort: 'astun', history_at: ago(72), history_tried_at: ago(72) })], now).resort, 'astun');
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
