// Piezas que usan varias vistas.
import { el } from './dom.js';
import { ui, levelClass } from './state.js';
import { icon } from './icons.js';

/** Nota sobre su color. */
export const chip = (score, extra, props) => el('span', { class: `chip ${levelClass(score)} ${extra || ''}`, ...props }, String(score));

/** «Abierta» o «Cerrada», si el parte lo dice. */
export const status = (b) => b?.open != null && el('span', { class: `status ${b.open ? 'open' : 'closed'}` }, b.open ? 'Abierta' : 'Cerrada');

/** Apartado plegable: el resumen ya adelanta lo importante. Recuerda si estaba abierto. */
export function fold(id, title, summary, content, onOpen) {
  const toggle = (e) => {
    const { open } = e.currentTarget;
    if (open === ui.open.has(id)) return;
    if (open) { ui.open.add(id); onOpen?.(); } else ui.open.delete(id);
  };
  return el('details', { class: 'card fold', open: ui.open.has(id), ontoggle: toggle },
    el('summary', { 'data-key': id }, el('div', {}, el('h3', {}, title), el('p', { class: 'note' }, summary)), icon('abrir', 20)),
    el('div', { class: 'inside' }, content));
}
