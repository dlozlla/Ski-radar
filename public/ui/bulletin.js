// Vista «Parte»: lo que publica la estación, cuánto corrige a la app y cómo apuntarlo a mano.
import { SNOW_TYPES, REPORT_TYPES, REPORT_DAYS } from '../lib/conditions.js';
import { hasDepth } from '../lib/report.js';
import { todayLocal, tooSoon } from '../lib/resorts.js';
import { el, num, cap, shortDay, relDay, leadOf, when } from './dom.js';
import { app, lastBulletin } from './state.js';
import { icon } from './icons.js';
import { depthChart } from './charts.js';
import { fold, status, facts, typeName, depthText, kmText, oldWarning } from './common.js';

/** «de hoy», «del miércoles 23». */
const ofDay = (date) => `de ${relDay(date)}`.replace('de el ', 'del ');
/** «Parte de hoy a las 08:20», o «Parte leído hoy a las 13:41» si la fuente no da la hora del parte. */
const title = (b) => `Parte ${b.read ? `leído ${relDay(b.date)}` : ofDay(b.date)}${b.time ? ` a las ${b.time}` : ''}`;
const link = (url, text, ...more) => el('a', { href: url, target: '_blank', rel: 'noopener' }, text, ...more);

/** Resumen de una línea que lleva a la vista completa. */
export function bulletinBar(f) {
  const b = lastBulletin(f);
  if (!b) {
    const why = !f.resort.bulletin ? 'Sin parte automático. Apúntalo para afinar la previsión' : f.bulletinAt ? 'La estación no publica un parte reciente' : 'Aún no se ha leído el parte de la estación';
    return el('a', { href: '#parte', class: 'bar', 'data-key': 'bar' }, el('span', {}, why), icon('abrir', 18));
  }
  const old = oldWarning(b, f.bulletinError);
  return el('a', { href: '#parte', class: 'bar', 'data-key': 'bar' }, el('span', {}, status(b), el('b', {}, facts(b)), el('small', {}, title(b), !old && b.depthDate && `, espesor ${ofDay(b.depthDate)}`), old && el('small', { class: 'old' }, icon('aviso', 16), old)), icon('abrir', 18));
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
  const snow = b.quality ?? typeName(b); const open = status(b);
  const missing = [!snow && 'cómo está la nieve', !hasDepth(b) && 'el espesor'].filter(Boolean);
  const old = oldWarning(b, f.bulletinError);
  const [low, high] = source?.depths ?? ['Mínimo', 'Máximo'];
  const meter = (label, value, total, text = num) => value != null && el('div', { class: 'gauge' }, el('span', {}, label), el('b', {}, text(value), total != null && el('small', {}, ` de ${num(total)}`)),
    total > 0 && el('span', { class: 'meter' }, el('i', { style: `width:${Math.min(100, (value / total) * 100)}%` })));
  return el('section', { class: 'card bulletin' },
    el('header', {}, el('div', {}, el('p', { class: 'date' }, title(b)), el('h2', {}, snow || open || 'Sin dato de nieve')), snow && open),
    hasDepth(b) && el('div', { class: 'depths' }, [[low, b.min], [high, b.max]].map(([k, v]) => v != null && el('div', {}, el('b', {}, num(v), el('small', {}, ' cm')), el('span', {}, k)))),
    old && el('p', { class: 'old' }, icon('aviso', 18), `${old}.`),
    b.depthDate && el('p', { class: 'note' }, `La estación da este espesor desde ${relDay(b.depthDate)}. ${old ? 'Puede estar atrasado o no haber cambiado: la' : 'La'} previsión parte de ese día y suma lo que ha nevado y fundido después.`),
    b.open !== false && [
      missing.length > 0 && el('p', { class: 'note' }, `El parte no dice ${missing.join(' ni ')}.`,
        !hasDepth(b) && f.resort.depthAt && [' Mira el espesor en ', link(f.resort.depthAt.url, f.resort.depthAt.name, icon('fuera', 14)), ' y apúntalo en «Corregir a mano».']),
      meter('Pistas abiertas', b.runs, b.runsTotal), meter('Remontes abiertos', b.lifts, b.liftsTotal), meter('Kilómetros esquiables', b.km, b.kmTotal, () => kmText(b)),
      b.sectors?.length > 0 && sectorTable(b)],
    source && el('p', { class: 'note' },
      source.joint && `Parte conjunto de ${source.joint}. `,
      'Leído de ', link(source.url, source.name, icon('fuera', 14)), b.credits?.length > 0 && [', que lo reúne de ', b.credits.map((c, i) => [i > 0 && ', ', link(c.url, c.name)])],
      '. Confírmalo con ', b.site ? link(b.site, 'la estación') : 'la estación', ' antes de ir. ',
      f.bulletinAt && `Comprobado el ${when(f.bulletinAt)}. `,
      !tooSoon(f.resort, f.bulletinAt) && el('button', { type: 'button', class: 'link', onclick: () => app.act('Leyendo el parte…', () => app.source.refresh(f.id, ['bulletin'])) }, 'Actualizar')));
}

/** Pistas y remontes abiertos por sectores, o solo pistas por dificultad: lo que dé la fuente. */
function sectorTable({ sectors, by = 'Sector' }) {
  const lifts = sectors.some((s) => s.lifts);
  const cell = (x) => el('td', { class: 'n' }, x ? [el('b', {}, num(x[0])), ` de ${num(x[1])}`] : '–');
  return el('table', { class: 'data sectors' }, el('thead', {}, el('tr', {}, el('th', {}, by), el('th', { class: 'n' }, lifts ? 'Pistas' : 'Abiertas'), lifts && el('th', { class: 'n' }, 'Remontes'))),
    el('tbody', {}, sectors.map((s) => el('tr', { class: !s.runs?.[0] && !s.lifts?.[0] && 'off' }, el('td', {}, s.name), cell(s.runs), lifts && cell(s.lifts)))));
}

/** Compara lo que calculaba la app con lo que dice el parte. */
function effectCard(f, b) {
  const was = hasDepth(b) && f.report.checks[b.depthDate ?? b.date];
  return el('section', { class: 'card' }, el('h3', {}, 'Cómo corrige la previsión'),
    was && el('div', { class: 'versus' }, [['Base', was.base, b.min], ['Cima', was.cima, b.max]].map(([name, app_, real]) => real != null && el('div', {},
      el('span', {}, name), el('p', {}, el('span', {}, `${num(app_)} cm`), ' → ', el('b', {}, `${num(real)} cm`)), el('small', {}, app_ === real ? 'Coincidían' : `La app calculaba ${num(Math.abs(app_ - real))} cm ${app_ > real ? 'de más' : 'de menos'}`)))),
    el('p', { class: 'note' }, was ? `Los días siguientes se calculan a partir ${b.depthDate ? `del espesor ${ofDay(b.depthDate)}` : b.type ? 'del espesor y la nieve del parte' : 'del espesor del parte'}.`
      : b ? `Este parte no trae espesores, así que ${b.type ? 'solo corrige el estado de la nieve' : 'la previsión sigue con su propio cálculo'}.` : 'Cuando haya un parte, los próximos días se calcularán a partir de él.'),
    el('h4', {}, 'Espesor de la última semana y previsto (cm)'), depthChart(f));
}

function historyCard(f) {
  const auto = new Map(f.bulletins.filter((b) => hasDepth(b) || typeName(b)).map((b) => [b.date, b]));
  const dates = [...new Set([...f.observations.map((o) => o.date), ...auto.keys()])].sort().reverse().slice(0, 14);
  if (!dates.length) return null;
  return el('section', { class: 'card' }, el('h3', {}, 'Historial de partes'), el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, ['Día', 'Espesor', 'Nieve', ''].map((h) => el('th', {}, h)))),
    el('tbody', {}, dates.map((date) => {
      const a = auto.get(date); const own = f.observations.find((o) => o.date === date);
      return el('tr', {}, el('td', {}, cap(leadOf(date) > -2 ? relDay(date) : shortDay(date))), el('td', {}, depthText(own) ?? depthText(a) ?? '–'), el('td', {}, own?.type ? SNOW_TYPES[own.type].name : a ? typeName(a) ?? '–' : '–'),
        el('td', { class: 'n' }, own && el('button', { type: 'button', class: 'link', 'aria-label': `Quitar lo apuntado ${relDay(date)}`, onclick: () => app.act('Recalculando…', () => app.source.unobserve(f.id, date)) }, 'Quitar')));
    }))),
  f.observations.length > 0 && el('p', { class: 'note' }, '«Quitar» borra lo apuntado a mano, también para los demás. El parte automático se conserva.'));
}

function manualCard(f) {
  const today = todayLocal();
  const first = new Date(Date.parse(today) - REPORT_DAYS * 864e5).toISOString().slice(0, 10);
  const input = (name, label, p) => el('label', {}, label, el('input', { name, ...p }));
  const save = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    const cm = (x) => (x === '' ? null : +x);
    app.act('Recalculando…', () => app.source.observe(f.id, { date: v.date, min: cm(v.min), max: cm(v.max), type: v.type || null }));
  };
  const form = el('form', { class: 'manual', onsubmit: save },
    input('date', 'Día', { type: 'date', required: true, min: first, max: today, value: today }),
    el('label', {}, 'Nieve en pista', el('select', { name: 'type' }, el('option', { value: '' }, 'Sin indicar'), REPORT_TYPES.map((t) => el('option', { value: t }, SNOW_TYPES[t].name)))),
    input('min', 'Mínimo (cm)', { type: 'number', min: 0, max: 1000, inputmode: 'numeric' }),
    input('max', 'Máximo (cm)', { type: 'number', min: 0, max: 1000, inputmode: 'numeric' }),
    el('button', {}, 'Guardar'));
  if (f.resort.bulletin) return fold('manual', 'Corregir a mano', 'Lo que pongas manda sobre el parte automático y vale para todos.', form);
  return el('section', { class: 'card' }, el('h3', {}, 'Apuntar el parte'),
    el('p', { class: 'note' }, 'Copia el espesor, el tipo de nieve o las dos cosas del parte de la estación. Vale para todos los que la siguen.'), form);
}
