// Piezas que usan varias vistas.
import { SNOW_TYPES } from '../lib/conditions.js';
import { hasDepth } from '../lib/report.js';
import { el, leadOf, num, span } from './dom.js';
import { ui, levelClass } from './state.js';
import { icon } from './icons.js';

/** Nota sobre su color. Hueca y con borde discontinuo si los modelos no coinciden en ella. */
export const chip = (score, { split, best, ...props } = {}) => el('span', { class: ['chip', levelClass(score), split && 'split', best && 'top-day'].filter(Boolean).join(' '), ...props }, String(score));
/** Lo que está en duda un día: «0–31 cm de nieve y nota 28–97». Vacío si los modelos coinciden. */
export const doubt = ({ split, snow, score }) => [split.snow && `${span(snow, ' cm')} de nieve`, split.score && `nota\u00a0${span(score)}`].filter(Boolean).join(' y ');
/** Leyenda de lo que se dibuja con borde discontinuo. */
export const doubtKey = () => el('span', { class: 'key' }, el('i', { class: 'sample' }), 'Los modelos no coinciden: puede cambiar');

/** De un parte de antes de ayer no se puede decir si la estación está abierta. */
export const isRecent = (b) => b != null && leadOf(b.date) > -2;
/** «Abierta» o «Cerrada», si lo dice un parte reciente. */
export const status = (b) => isRecent(b) && b.open != null && el('span', { class: `status ${b.open ? 'open' : 'closed'}` }, b.open ? 'Abierta' : 'Cerrada');

/** Nombre de la nieve del parte, o null si no la dice. */
export const typeName = (b) => (b.type ? SNOW_TYPES[b.type].name : b.quality);
/** Espesor del parte: «15–50 cm». Alguna fuente solo da el de abajo o el de arriba. */
export const depthText = (b) => (!hasDepth(b) ? null : b.max == null ? `${num(b.min)} cm abajo` : b.min == null ? `${num(b.max)} cm arriba` : span([b.min, b.max], ' cm'));
export const kmText = (b) => `${b.kmAbout ? '≈ ' : ''}${num(b.km)}`;
/** Lo esencial de un parte en una línea: «10,1 km · 15–50 cm · Húmeda». */
export const facts = (b) => [b.open && b.km != null && `${kmText(b)} km`, depthText(b), typeName(b)].filter(Boolean).join(' · ');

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
