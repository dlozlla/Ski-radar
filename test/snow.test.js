import test from 'node:test';
import assert from 'node:assert/strict';
import { createPack, simulate, snowFraction, depthOf, calibrate } from '../public/lib/snow.js';
import { summarizeDays } from '../public/lib/conditions.js';

const hours = (days, f, start = '2027-01-01') => Array.from({ length: days * 24 }, (_, i) => {
  const t = new Date(Date.parse(`${start}T00:00Z`) + i * 3600e3).toISOString().slice(0, 16);
  return { time: t, T: -4, P: 0, RH: 80, SW: 0, wind: 5, gust: 10, cloud: 10, low: 0, ...f(i, i % 24) };
});
const run = (depth, hs) => summarizeDays(simulate(createPack(depth), hs), hs[0].time.slice(0, 10));

test('la fase de la precipitación depende de la temperatura', () => {
  assert.equal(snowFraction(-3, 90), 1);
  assert.equal(snowFraction(6, 90), 0);
});

test('nevada fría sobre buena base: polvo y opciones altas de nieve virgen', () => {
  const d = run(80, hours(2, (i) => ({ P: i < 32 ? 1 : 0 })))[1];
  assert.equal(d.piste, 'polvo');
  assert.equal(d.off, 'polvo');
  assert.equal(d.powder.level, 3);
  assert.ok(d.depth > 100);
});

test('dos días después de nevar queda polvo dura y luego dura', () => {
  const ds = run(80, hours(10, (i) => ({ P: i < 20 ? 0.8 : 0 })));
  assert.equal(ds[3].piste, 'polvo_dura');
  assert.equal(ds[9].piste, 'dura');
  assert.equal(ds[9].powder.level, 0);
});

test('el viento estropea la nieve virgen', () => {
  const wind = run(80, hours(2, (i) => ({ P: i < 32 ? 1 : 0, gust: 65 })))[1];
  assert.equal(wind.off, 'venteada');
  assert.equal(wind.powder.level, 2);
});

test('lluvia: nieve húmeda; al helar después: hielo', () => {
  const ds = run(80, hours(3, (i) => (i < 30 ? { T: 4, P: i > 8 ? 1 : 0, RH: 95 } : { T: -6 })));
  assert.equal(ds[0].piste, 'humeda');
  assert.equal(ds[2].piste, 'hielo');
  assert.equal(ds[2].off, 'costra');
});

test('heladas de noche y sol de día: nieve primavera', () => {
  const ds = run(80, hours(5, (_, h) => (h >= 9 && h <= 18 ? { T: 6, SW: 500 } : { T: -4 })));
  assert.equal(ds[4].piste, 'primavera');
  assert.ok(ds[4].depth < ds[0].depth);
});

test('sin nieve no se puede esquiar, haga el tiempo que haga', () => {
  const d = run(0, hours(1, () => ({})))[0];
  assert.equal(d.piste, 'insuficiente');
  assert.equal(d.score, 0);
});

test('el viento muy fuerte hunde la nota aunque haya nieve', () => {
  assert.ok(run(120, hours(1, () => ({ gust: 95 })))[0].score <= 30);
});

test('calibrar deja el espesor del parte, por arriba y por abajo', () => {
  for (const target of [0, 30, 150]) {
    const p = createPack(80);
    simulate(p, hours(1, () => ({ P: 0.5 })));
    calibrate(p, target);
    assert.ok(Math.abs(depthOf(p) - target) < 0.1);
  }
});

test('una nevada tranquila tapa el viento anterior', () => {
  const d = run(80, hours(3, (i) => (i < 30 ? { P: 0.3, gust: 70 } : { P: 0.8 })))[2];
  assert.equal(d.off, 'polvo');
});
