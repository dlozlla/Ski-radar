import test from 'node:test';
import assert from 'node:assert/strict';
import { createPack, simulate, snowFraction, depthOf, calibrate } from '../public/lib/snow.js';
import { summarizeDays, levelOf } from '../public/lib/conditions.js';
import { agreement, mergeBulletins, tierOf } from '../public/lib/report.js';
import { bestLabel, dayText } from '../public/ui/common.js';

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

test('la nieve que confirma un parte ya está pisada: apenas se asienta, y la reciente sigue contando', () => {
  const storm = hours(8, (i) => ({ P: i < 34 ? 1.2 : 0 }));
  const at = (rs, day) => rs[day * 24 + 9];
  const free = simulate(createPack(30), storm);
  const top = Math.round(at(free, 1).depth);
  const seen = simulate(createPack(30), storm, { observed: { '2027-01-02': { depth: top } } });
  assert.ok(at(free, 7).depth < 0.75 * top); // sin parte, la nieve recién caída se hunde
  assert.ok(at(seen, 7).depth > 0.95 * top); // con él, no
  for (const f of ['f24', 'f48', 'f72']) assert.ok(Math.abs(at(seen, 2)[f] - at(free, 2)[f]) < 1, f);
});

test('después de un parte, la pista sigue fundiendo y sumando nevadas', () => {
  const observed = { '2027-01-01': { depth: 80 } };
  const end = (f) => simulate(createPack(30), hours(5, f), { observed }).at(-1).depth;
  assert.ok(end(() => ({ T: 8, SW: 300 })) < 75);
  assert.ok(end((i) => ({ P: i > 90 ? 1 : 0 })) > 95);
  assert.equal(end(() => ({ T: 25, SW: 900 })), 0);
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

const DAY = '2027-01-01';
const dayOf = ([snow, score]) => ({ media: [{ date: DAY, snow, score }] });
/** Compara un día el modelo que se ve con los demás, cada uno como [nieve, nota]: si están en duda la nieve y la nota, y la fiabilidad. */
const doubts = (shown, ...others) => {
  const c = agreement({ shown: dayOf(shown), ...others.map(dayOf) }, 'media', DAY, 0, 'shown');
  return [c.split.snow, c.split.score, c.confidence];
};

test('el detalle baja con la antelación', () => {
  assert.deepEqual([0, 6, 7, 9, 10, 14].map(tierOf), [0, 0, 1, 1, 2, 2]);
  const at = (lead) => agreement({ a: dayOf([0, 70]), b: dayOf([0, 70]) }, 'media', DAY, lead, 'a').confidence;
  assert.deepEqual([0, 6, 7, 9, 10, 14].map(at), ['alta', 'alta', 'media', 'media', 'baja', 'baja']);
});

test('avisa si al menos dos modelos se apartan de lo que se ve, y en qué', () => {
  assert.deepEqual(doubts([31, 97], [28, 90], [1, 28], [0, 51]), [true, true, 'baja']);
  assert.deepEqual(doubts([31, 97], [28, 90], [27, 91], [0, 28]), [false, false, 'media']); // uno suelto no basta
  assert.deepEqual(doubts([0, 57], [0, 87], [0, 89], [0, 88]), [false, true, 'baja']); // el que se ve es el que se sale
  assert.deepEqual(doubts([14, 97], [0, 91], [0, 91]), [true, false, 'baja']); // la nieve cambia, la nota no
  assert.deepEqual(doubts([0, 56], [0, 75], [0, 42]), [false, false, 'media']); // lejos entre ellos, no de lo que se ve
  assert.deepEqual(doubts([0, 80], [0, 78], [2, 81]), [false, false, 'alta']);
});

test('cada nota se enseña como un día malo, regular o bueno', () => {
  assert.deepEqual([0, 44, 45, 64, 65, 100].map(levelOf), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual([dayText(70), dayText(66, 98), dayText(20, 70)], ['día bueno', 'día bueno', 'día de malo a bueno']);
  const label = (score, doubtful) => bestLabel({ score }, { split: { score: doubtful } });
  assert.deepEqual([label(45, false), label(90, true), label(44, true)], ['Mejor día', 'Mejor día, si se cumple', 'Semana floja. El día menos malo']);
});

test('cuánto tienen que apartarse', () => {
  const twice = (shown, other) => doubts(shown, other, other).slice(0, 2);
  assert.deepEqual(twice([0, 97], [0, 67]), [false, false]); // día bueno con todos
  assert.deepEqual(twice([0, 97], [0, 64]), [false, true]);
  assert.deepEqual(twice([0, 5], [0, 40]), [false, false]); // y malo con todos
  assert.deepEqual(twice([0, 70], [0, 40]), [false, true]);
  assert.deepEqual(twice([0, 69], [0, 40]), [false, false]);
  assert.deepEqual(twice([0, 80], [9, 80]), [false, false]);
  assert.deepEqual(twice([0.4, 80], [9.6, 80]), [true, false]); // se compara lo que se enseña: 0 y 10 cm
  assert.deepEqual(twice([10, 80], [30, 80]), [false, false]); // bastante nieve con todos
  assert.deepEqual(twice([10, 80], [31, 80]), [true, false]);
});

test('«Automático» entra en la horquilla, pero no cuenta como un modelo más', () => {
  const c = agreement({ best_match: dayOf([20, 80]), a: dayOf([1, 80]), b: dayOf([19, 80]) }, 'media', DAY, 0, 'a');
  assert.deepEqual([c.models, c.snow, c.split.snow], [2, [1, 20], false]); // solo se aparta «b», y «Automático» lo repite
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
  // Lo guardado antes de saber la fecha es el mismo dato repetido, aunque conserva el tipo de nieve
  assert.deepEqual(mergeBulletins([{ date: 'd', ...same }, { date: 'c', ...same, depthDate: null, type: 'dura' }, { date: 'b', ...same, depthDate: null }]), [{ date: 'c', min: null, max: null, type: 'dura' }, { date: 'a', min: 15, max: 60, type: null }]);
  // El tipo de nieve sí es del día del parte
  assert.deepEqual(mergeBulletins([{ date: 'b', ...same, type: 'dura' }]), [{ date: 'a', min: 15, max: 60, type: null }, { date: 'b', min: null, max: null, type: 'dura' }]);
});
