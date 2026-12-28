import test from 'node:test';
import assert from 'node:assert/strict';
import { createPack, simulate, snowFraction, depthOf, calibrate } from '../public/lib/snow.js';
import { summarizeDays } from '../public/lib/conditions.js';
import { agreement, mergeBulletins, tierOf } from '../public/lib/report.js';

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

test('la nota dice qué es lo que más la baja', () => {
  const why = (depth, f) => run(depth, hours(1, () => f))[0].why;
  assert.equal(why(120, { gust: 95 }), 'mucho viento');
  assert.equal(why(15, {}), 'poco espesor');
  assert.equal(why(120, { T: 6, SW: 300 }), 'nieve húmeda');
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

test('no se inventan días: los incompletos o con huecos se descartan', () => {
  const partial = hours(3, () => ({})).slice(0, 48 + 18);
  assert.equal(run(80, partial).length, 2);
  const gap = hours(3, (i) => (i === 30 ? { P: null } : {}));
  assert.deepEqual(run(80, gap).map((d) => d.date), ['2027-01-01', '2027-01-03']);
});

test('si el modelo no da rachas o nubes, se dice', () => {
  const d = run(80, hours(1, () => ({ wind: 40, gust: null, cloud: null })))[0];
  assert.equal(d.gust, 60);
  assert.equal(d.gustKnown, false);
  assert.match(d.notes[0], /estimadas/);
  assert.equal(d.sky, 'sin_dato');
});

test('el detalle baja con la antelación', () => {
  assert.deepEqual([0, 6, 7, 9, 10, 14].map(tierOf), [0, 0, 1, 1, 2, 2]);
  const day = (date) => ({ date, snow: 0, depth: 80, score: 70 });
  const dates = Array.from({ length: 15 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`);
  const c = agreement({ a: { media: dates.map(day) }, b: { media: dates.map(day) } }, 'media');
  assert.equal(c[0].confidence, 'alta');
  assert.ok(c.slice(7).every((x) => x.confidence !== 'alta'));
  assert.ok(c.slice(10).every((x) => x.confidence === 'baja'));
});

test('avisa de en qué no coinciden los modelos', () => {
  const one = ([snow, score]) => ({ media: [{ date: '2027-01-01', snow, score }] });
  const compare = (a, b) => { const [c] = agreement({ a: one(a), b: one(b) }, 'media'); return [c.split.snow, c.split.score, c.confidence]; };
  assert.deepEqual(compare([31, 97], [0.4, 28]), [true, true, 'baja']);
  assert.deepEqual(compare([14, 97], [0, 91]), [true, false, 'baja']); // la nieve cambia, la nota no
  assert.deepEqual(compare([0, 70], [0, 40]), [false, true, 'baja']);
  assert.deepEqual(compare([0, 69], [0, 40]), [false, false, 'media']);
  assert.deepEqual(compare([9, 80], [0, 80]), [false, false, 'alta']);
  assert.deepEqual(compare([9.6, 80], [0.4, 80]), [true, false, 'baja']); // se compara lo que se enseña: 0–10 cm
  assert.deepEqual(compare([30, 80], [10, 80]), [false, false, 'media']); // bastante nieve con los dos
  assert.deepEqual(compare([31, 80], [10, 80]), [true, false, 'baja']);
});

test('«Automático» cuenta para la horquilla, pero no como un modelo más', () => {
  const m = (snow) => ({ media: [{ date: '2027-01-01', snow, score: 80 }] });
  const [c] = agreement({ best_match: m(20), gfs_seamless: m(1) }, 'media');
  assert.deepEqual([c.models, c.snow, c.split.snow], [1, [1, 20], true]);
});

const runWith = (observed, hs) => summarizeDays(simulate(createPack(80), hs, { observed, elevation: 1800 }), hs[0].time.slice(0, 10));

test('el estado del parte se arrastra a los días siguientes hasta que algo lo cambia', () => {
  const calm = runWith({ '2027-01-01': { type: 'polvo' } }, hours(7, () => ({})));
  assert.deepEqual(calm.map((d) => d.piste), ['polvo', 'polvo_dura', 'polvo_dura', 'polvo_dura', 'polvo_dura', 'dura', 'dura']);
  assert.deepEqual(calm.map((d) => d.reported), [true, false, false, false, false, false, false]);
  const snows = runWith({ '2027-01-01': { type: 'hielo' } }, hours(4, (i) => ({ P: i >= 54 && i < 80 ? 1 : 0 })));
  assert.deepEqual(snows.map((d) => d.piste), ['hielo', 'hielo', 'polvo', 'polvo']);
  const freezes = runWith({ '2027-01-01': { type: 'humeda' } }, hours(2, () => ({ T: -6 })));
  assert.equal(freezes[1].piste, 'hielo');
});

test('el parte habla de las pistas: no cambia la nieve virgen de fuera', () => {
  const hs = hours(3, (i) => ({ P: i < 32 ? 1 : 0 }));
  const a = runWith({}, hs); const b = runWith({ '2027-01-02': { type: 'dura' } }, hs);
  assert.equal(b[1].piste, 'dura');
  assert.deepEqual(b.map((d) => [d.off, d.powder.level]), a.map((d) => [d.off, d.powder.level]));
});

test('noche anterior, mañana y tarde: reparte bien y omite lo que falta', () => {
  const ds = runWith({}, hours(7, (_, h) => ({ P: h >= 12 && h < 18 ? 1 : 0, T: h < 12 ? -6 : -2 })));
  assert.deepEqual(ds[0].parts.map((p) => p.name), ['Mañana', 'Tarde']); // no hay datos de la víspera
  assert.deepEqual(ds[1].parts.map((p) => p.name), ['Noche', 'Mañana', 'Tarde']);
  const [night, am, pm] = ds[1].parts;
  assert.equal(am.snow, 0); assert.equal(night.snow, 0);
  assert.equal(pm.sky, 'nevada'); assert.ok(pm.snow > 4);
  assert.equal(am.snowLine, null); assert.ok(pm.snowLine > 500 && pm.snowLine < 1800);
  assert.deepEqual([night.tMin, night.tMax], [-6, -2]); // de las 18 h de la víspera a las 6 h
  assert.ok(am.chill < -6);
  assert.equal(ds[6].parts.length, 0); // más allá del sexto día
});

test('la nieve de cada jornada va de cierre a cierre y coincide con la suma de sus tramos', () => {
  // Nieva de 20 a 4 h entre el primer y el segundo día, y luego sale el sol
  const ds = runWith({}, hours(3, (i) => ({ P: i >= 20 && i < 28 ? 2 : 0 })));
  assert.equal(ds[0].snow, 0);
  assert.ok(ds[1].snow > 15);
  assert.deepEqual([ds[1].sky, ds[1].night], ['sol', true]); // sol y mucha nieve nueva: se explica
  assert.ok(Math.abs(ds[1].snow - ds[1].parts.reduce((s, p) => s + p.snow, 0)) < 0.2);
  assert.deepEqual([ds[2].snow, ds[2].night], [0, false]);
  const byDay = runWith({}, hours(2, (i) => ({ P: i >= 32 && i < 42 ? 2 : 0 })))[1]; // de 8 a 18 h
  assert.deepEqual([byDay.sky, byDay.night], ['nevada', false]);
});

test('lo apuntado a mano manda sobre el parte automático y este completa lo que falta', () => {
  const auto = [{ date: 'a', min: 15, max: 50, type: 'polvo_dura' }, { date: 'b', min: null, max: null, type: null }];
  assert.deepEqual(mergeBulletins(auto, [{ date: 'a', min: null, max: null, type: 'dura' }]), [{ date: 'a', min: 15, max: 50, type: 'dura' }]);
  assert.deepEqual(mergeBulletins(auto, [{ date: 'a', min: 20, max: 60, type: null }]), [{ date: 'a', min: 20, max: 60, type: 'polvo_dura' }]);
});

test('un espesor que no ha cambiado cuenta una vez, en su fecha', () => {
  const same = { depthDate: 'a', min: 15, max: 60, type: null };
  assert.deepEqual(mergeBulletins([{ date: 'c', ...same }, { date: 'b', ...same }, { date: 'a', ...same, depthDate: null }]), [{ date: 'a', min: 15, max: 60, type: null }]);
  // El tipo de nieve sí es del día del parte
  assert.deepEqual(mergeBulletins([{ date: 'b', ...same, type: 'dura' }]), [{ date: 'a', min: 15, max: 60, type: null }, { date: 'b', min: null, max: null, type: 'dura' }]);
});
