// Vista «Parte»: lo que publica la estación, cuánto corrige a la app y cómo apuntarlo a mano.
import { SNOW_TYPES, REPORT_TYPES } from '../lib/conditions.js';
import { todayLocal } from '../lib/resorts.js';
import { el, num, span, cap, shortDay, relDay, leadOf, when } from './dom.js';
import { app, lastBulletin } from './state.js';
import { icon } from './icons.js';
import { depthChart } from './charts.js';
import { fold, status } from './common.js';

const typeName = (b) => (b.type ? SNOW_TYPES[b.type].name : b.quality);
/** «Parte de hoy a las 08:20», «Parte del miércoles 23». */
const title = (b) => `Parte ${`de ${relDay(b.date)}`.replace('de el ', 'del ')}${b.time ? ` a las ${b.time}` : ''}`;

/** Resumen de una línea que lleva a la vista completa. */
export function bulletinBar(f) {
  const b = lastBulletin(f);
  if (!b) {
    const why = !f.resort.bulletin ? 'Sin parte automático. Apúntalo para afinar la previsión' : f.bulletinAt ? 'La estación no publica un parte reciente' : 'Aún no se ha leído el parte de la estación';
    return el('a', { href: '#parte', class: 'bar', 'data-key': 'bar' }, el('span', {}, why), icon('abrir', 18));
  }
  const facts = [b.km != null && b.open && `${num(b.km)} km`, b.min != null && span([b.min, b.max], ' cm'), typeName(b)].filter(Boolean).join(' · ');
  return el('a', { href: '#parte', class: 'bar', 'data-key': 'bar' }, el('span', {}, status(b), el('b', {}, facts), el('small', {}, title(b))), icon('abrir', 18));
}

export function bulletinView(f) {
  const b = lastBulletin(f); const source = f.resort.bulletin;
  const effect = f.report && effectCard(f, b);
  const own = el('div', {}, manualCard(f), historyCard(f));
  return [
    b ? bulletinCard(f, b) : el('section', { class: 'card' }, el('h2', {}, f.bulletinAt ? 'Sin parte reciente' : 'Sin parte todavía'),
      el('p', {}, source ? `Se lee solo de ${source.name}, varias veces al día.` : 'Esta estación aún no tiene parte automático. Puedes apuntarlo a mano aquí debajo.')),
    source && f.bulletinError && el('p', { class: 'error' }, `La última lectura automática falló: ${f.bulletinError}.${b ? ' Se usa el último que se pudo leer.' : ''}`),
    el('div', { class: 'columns' }, b ? [effect, own] : [own, effect])]; // sin parte, lo primero es apuntarlo
}

function bulletinCard(f, b) {
  const source = f.resort.bulletin;
  const meter = (label, value, total) => value != null && el('div', { class: 'gauge' }, el('span', {}, label), el('b', {}, num(value), total != null && el('small', {}, ` de ${num(total)}`)),
    total > 0 && el('span', { class: 'meter' }, el('i', { style: `width:${Math.min(100, (value / total) * 100)}%` })));
  return el('section', { class: 'card bulletin' },
    el('header', {}, el('div', {}, el('p', { class: 'date' }, title(b)), el('h2', {}, b.quality ?? 'Sin dato de nieve')), status(b)),
    el('div', { class: 'depths' }, b.min == null ? el('p', {}, 'El parte no indica espesores.') : [['Mínimo', b.min], ['Máximo', b.max]].map(([k, v]) => el('div', {}, el('b', {}, num(v), el('small', {}, ' cm')), el('span', {}, k)))),
    meter('Pistas abiertas', b.runs, b.runsTotal), meter('Remontes abiertos', b.lifts, b.liftsTotal), meter('Kilómetros esquiables', b.km, b.kmTotal),
    b.sectors?.length > 0 && sectorTable(b.sectors),
    source && el('p', { class: 'note' }, 'Leído de ', el('a', { href: source.url, target: '_blank', rel: 'noopener' }, source.name, icon('fuera', 14)), '. Confírmalo con la estación antes de ir. ',
      f.bulletinAt && `Comprobado el ${when(f.bulletinAt)}. `, el('button', { type: 'button', class: 'link', onclick: () => app.act('Leyendo el parte…', () => app.source.refresh(f.id, ['bulletin'])) }, 'Actualizar')));
}

function sectorTable(sectors) {
  const cell = (x) => el('td', { class: 'n' }, x ? [el('b', {}, num(x[0])), ` de ${num(x[1])}`] : '–');
  return el('table', { class: 'data sectors' }, el('thead', {}, el('tr', {}, el('th', {}, 'Sector'), el('th', { class: 'n' }, 'Pistas'), el('th', { class: 'n' }, 'Remontes'))),
    el('tbody', {}, sectors.map((s) => el('tr', { class: !s.runs?.[0] && !s.lifts?.[0] && 'off' }, el('td', {}, s.name), cell(s.runs), cell(s.lifts)))));
}

/** Compara lo que calculaba la app con lo que dice el parte. */
function effectCard(f, b) {
  const was = b?.min != null && f.report.checks[b.date];
  return el('section', { class: 'card' }, el('h3', {}, 'Cómo corrige la previsión'),
    was && el('div', { class: 'versus' }, [['Base', was.base, b.min], ['Cima', was.cima, b.max]].map(([name, app_, real]) => el('div', {},
      el('span', {}, name), el('p', {}, el('span', {}, `${num(app_)} cm`), ' → ', el('b', {}, `${num(real)} cm`)), el('small', {}, app_ === real ? 'Coincidían' : `La app calculaba ${num(Math.abs(app_ - real))} cm ${app_ > real ? 'de más' : 'de menos'}`)))),
    el('p', { class: 'note' }, was ? 'Los próximos días se calculan a partir del espesor y la nieve del parte.'
      : b ? 'Este parte no trae espesores, así que la previsión sigue con su propio cálculo.' : 'Cuando haya un parte, los próximos días se calcularán a partir de él.'),
    el('h4', {}, 'Espesor de la última semana y previsto (cm)'), depthChart(f));
}

function historyCard(f) {
  const auto = new Map(f.bulletins.filter((b) => b.min != null || b.quality).map((b) => [b.date, b]));
  const dates = [...new Set([...f.observations.map((o) => o.date), ...auto.keys()])].sort().reverse().slice(0, 14);
  if (!dates.length) return null;
  const depth = (x) => (x?.min != null ? span([x.min, x.max], ' cm') : null);
  return el('section', { class: 'card' }, el('h3', {}, 'Historial de partes'), el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, ['Día', 'Espesor', 'Nieve', ''].map((h) => el('th', {}, h)))),
    el('tbody', {}, dates.map((date) => {
      const a = auto.get(date); const own = f.observations.find((o) => o.date === date);
      return el('tr', {}, el('td', {}, cap(leadOf(date) > -2 ? relDay(date) : shortDay(date))), el('td', {}, depth(own) ?? depth(a) ?? '–'), el('td', {}, own?.type ? SNOW_TYPES[own.type].name : a ? typeName(a) ?? '–' : '–'),
        el('td', { class: 'n' }, own && el('button', { type: 'button', class: 'link', 'aria-label': `Quitar lo apuntado ${relDay(date)}`, onclick: () => app.act('Recalculando…', () => app.source.unobserve(f.id, date)) }, 'Quitar')));
    }))),
  f.observations.length > 0 && el('p', { class: 'note' }, '«Quitar» borra lo que apuntaste a mano. El parte automático se conserva.'));
}

function manualCard(f) {
  const today = todayLocal();
  const input = (name, label, p) => el('label', {}, label, el('input', { name, ...p }));
  const save = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    const cm = (x) => (x === '' ? null : +x);
    app.act('Recalculando…', () => app.source.observe(f.id, { date: v.date, min: cm(v.min), max: cm(v.max), type: v.type || null }));
  };
  const form = el('form', { class: 'manual', onsubmit: save },
    input('date', 'Día', { type: 'date', required: true, max: today, value: today }),
    el('label', {}, 'Nieve en pista', el('select', { name: 'type' }, el('option', { value: '' }, 'Sin indicar'), REPORT_TYPES.map((t) => el('option', { value: t }, SNOW_TYPES[t].name)))),
    input('min', 'Mínimo (cm)', { type: 'number', min: 0, max: 1000, inputmode: 'numeric' }),
    input('max', 'Máximo (cm)', { type: 'number', min: 0, max: 1000, inputmode: 'numeric' }),
    el('button', {}, 'Guardar'));
  if (f.resort.bulletin) return fold('manual', 'Corregir a mano', 'Lo que pongas manda sobre el parte automático.', form);
  return el('section', { class: 'card' }, el('h3', {}, 'Apuntar el parte'),
    el('p', { class: 'note' }, 'Copia el espesor, el tipo de nieve o las dos cosas del parte de la estación.'), form);
}
