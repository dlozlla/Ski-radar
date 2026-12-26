import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createTracker } from '../src/tracker.js';
import { createApp } from '../src/app.js';
import { fetchWeather } from '../src/demo.js';
import { parseHourly } from '../src/openmeteo.js';

const resorts = new Map([
  ['san-isidro', { id: 'san-isidro', name: 'San Isidro', lat: 43, lon: -5, base: 1500, top: 2100 }],
  ['otra', { id: 'otra', name: 'Otra', lat: 42, lon: 0, base: 1700, top: 2500 }],
]);

async function withApp(fetcher, fn) {
  const db = openDb(':memory:');
  db.seed('san-isidro');
  const tracker = createTracker({ db, resorts, fetchWeather: fetcher });
  const server = createApp({ db, tracker, resorts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const call = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call, { db, tracker }); } finally { server.close(); db.close(); }
}

test('seguir, consultar por modelo, evolución y dejar de seguir', () => withApp(fetchWeather, async (call, { tracker }) => {
  await tracker.refreshStale();
  const { body } = await call('POST', 'followed', { ids: ['otra'] });
  assert.deepEqual(body.map((f) => f.resort.id), ['san-isidro', 'otra']);
  const { report } = body[0];
  assert.equal(report.models.best_match.media.length, 15);
  assert.equal(report.models.meteofrance_seamless.media.length, 4);
  assert.equal(report.consensus.media[0].models, 5);
  assert.equal(report.consensus.media[14].models, 2);
  await call('POST', 'followed/san-isidro/refresh', {});
  const ev = await call('GET', `followed/san-isidro/evolution?model=gfs_seamless&band=cima&date=${report.today}`);
  assert.equal(ev.body.length, 2);
  assert.equal((await call('DELETE', 'followed/otra')).body.length, 1);
}));

test('un parte real corrige el espesor de ese día y los siguientes', () => withApp(fetchWeather, async (call, { tracker }) => {
  await tracker.refreshStale();
  const today = (await call('GET', 'followed')).body[0].report.today;
  const { body } = await call('POST', 'followed/san-isidro/observations', { date: today, min: 100, max: 200 });
  const m = body[0].report.models.ecmwf_ifs025;
  assert.ok(Math.abs(m.base[0].depth - 100) <= 1);
  assert.ok(Math.abs(m.media[0].depth - 150) <= 1);
  assert.ok(Math.abs(m.cima[0].depth - 200) <= 1);
  assert.ok(m.base[1].depth > 90);
}));

test('valida la entrada', () => withApp(fetchWeather, async (call) => {
  assert.equal((await call('POST', 'followed', { ids: ['nope'] })).status, 400);
  assert.equal((await call('POST', 'followed/san-isidro/observations', { date: '2099-01-01', min: 1, max: 2 })).status, 400);
  assert.equal((await call('POST', 'followed/san-isidro/observations', { date: '2026-01-01', min: 9, max: 2 })).status, 400);
  assert.equal((await call('GET', 'followed/otra/evolution')).status, 404);
}));

test('si falla la fuente se informa y se conserva la estación', () => withApp(async () => { throw new Error('sin red'); }, async (call, { tracker }) => {
  await tracker.refreshStale();
  const { body } = await call('GET', 'followed');
  assert.equal(body[0].error, 'sin red');
  assert.equal(body[0].report, null);
}));

test('los modelos con menos alcance se recortan donde acaban sus datos', () => {
  const hs = parseHourly({ time: ['a', 'b', 'c'], temperature_2m_x: [1, 2, null], precipitation_x: [0, 0, null] }, '_x');
  assert.equal(hs.length, 2);
  assert.equal(hs[0].gust, null);
});
