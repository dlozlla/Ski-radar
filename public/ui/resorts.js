// Vista «Estaciones»: compara las que sigues y permite elegirlas.
import { SNOW_TYPES } from '../lib/conditions.js';
import { RESORTS, AREAS } from '../lib/resorts.js';
import { el, $, num, cap, weekday, dayNum, leadOf, relDay, longDay } from './dom.js';
import { app, data, dayOf, agreementOf, firmDates, bestOf, set, ui, lastBulletin } from './state.js';
import { icon } from './icons.js';
import { chip, doubtKey, status, facts, isRecent } from './common.js';

/** Lo que ve quien entra por primera vez, o quien ha quitado todas. */
export const welcomeView = () => el('section', { class: 'card welcome' },
  el('img', { src: 'icon.svg', alt: '', width: 88, height: 88 }),
  el('h2', {}, '¿Qué día estará mejor la nieve?'),
  el('p', {}, 'Elige tus estaciones y verás de un vistazo la nota de cada día, la nieve que se espera y el parte.'),
  el('button', { type: 'button', class: 'wide', 'data-key': 'pick', onclick: openPicker }, 'Elegir estaciones'),
  el('p', { class: 'note' }, 'Tu lista se guarda en este dispositivo: cada persona tiene la suya.'));

export function resortsView() {
  const dates = [...new Set(data.followed.flatMap(firmDates))].sort().slice(0, 7);
  return [
    el('p', { class: 'note' }, 'Nota de cada día, de 0 a 100. Toca una estación para ver su previsión.',
      data.followed.some((f) => dates.some((d) => dayOf(f, d) && agreementOf(f, d).split.score)) && doubtKey()),
    dates.length > 0 && el('div', { class: 'cells heads', 'aria-hidden': 'true' }, dates.map((d) => el('span', {}, leadOf(d) === 0 ? 'Hoy' : cap(weekday(d)), el('b', {}, dayNum(d))))),
    ...data.followed.map((f) => resortCard(f, dates)),
    el('button', { type: 'button', class: 'wide', 'data-key': 'pick', onclick: openPicker }, 'Añadir o quitar estaciones')];
}

function resortCard(f, dates) {
  const b = lastBulletin(f);
  const days = dates.map((date) => dayOf(f, date));
  const best = bestOf(days.filter(Boolean));
  const sum = best ? `Mejor día${agreementOf(f, best.date).split.score ? ', si se cumple' : ''}: ${relDay(best.date).replace(/^el /, '')}, ${SNOW_TYPES[best.piste].name.toLowerCase()}` : f.pending ? 'En cola: llegará en unos minutos' : 'Sin previsión todavía';
  return el('button', { type: 'button', class: 'card resort', 'aria-current': f.resort.id === ui.resort && 'true', 'data-key': `resort-${f.id}`, onclick: () => { set({ resort: f.resort.id }); location.hash = 'prevision'; } },
    el('span', { class: 'top' }, el('b', {}, f.resort.name), status(b), icon('abrir', 18)),
    isRecent(b) && facts(b) && el('span', {}, facts(b)),
    el('span', { class: 'note' }, sum),
    el('span', { class: 'cells' }, days.map((d, i) => (d ? resortChip(d, agreementOf(f, dates[i]), d === best) : el('span', { class: 'chip none' }, '–')))));
}

const resortChip = (d, { split }, best) => chip(d.score, { split: split.score, best, 'aria-label': `${longDay(d.date)}: ${d.score}${split.score ? ', los modelos no coinciden' : ''}` });

/** Diálogo con todo el catálogo: marcadas, las que ya sigues. */
export function openPicker() {
  const followed = new Set(data.followed.map((f) => f.id));
  $('#options').replaceChildren(...AREAS.map((area) => {
    const list = RESORTS.filter((r) => r.area === area);
    const boxes = list.map((r) => el('input', { type: 'checkbox', value: r.id, checked: followed.has(r.id) }));
    const all = () => { const on = !boxes.every((b) => b.checked); boxes.forEach((b) => { b.checked = on; }); };
    return el('fieldset', {}, el('legend', {}, area), list.length > 1 && el('button', { type: 'button', class: 'link', onclick: all }, 'Marcar o quitar todas'),
      list.map((r, i) => el('label', {}, boxes[i], el('span', {}, r.name, r.region !== area && el('small', {}, ` ${r.region}`)))));
  }));
  $('#picker').returnValue = '';
  $('#picker').showModal();
}

export function closePicker() {
  if ($('#picker').returnValue !== 'ok') return;
  const chosen = [...document.querySelectorAll('#options input:checked')].map((i) => i.value);
  const before = data.followed.map((f) => f.id);
  const kept = before.filter((id) => chosen.includes(id));
  const add = chosen.filter((id) => !kept.includes(id));
  if (!add.length && kept.length === before.length) return;
  app.act(add.length ? `Cargando ${num(add.length)} ${add.length > 1 ? 'estaciones' : 'estación'}…` : 'Guardando…', async () => {
    await app.source.choose([...kept, ...add]);
    if (!before.length && add.length > 1) location.hash = 'estaciones'; // al estrenar la lista, primero se comparan
  });
}
