// Piezas que usan varias vistas.
import { SNOW_TYPES, levelOf } from '../lib/conditions.js';
import { hasDepth } from '../lib/report.js';
import { el, leadOf, num, relDay, span } from './dom.js';
import { ui } from './state.js';
import { icon, star, faceIcon } from './icons.js';

export const dayWord = (score) => ['malo', 'regular', 'bueno'][levelOf(score)];
/** «día bueno» o, con la nota más baja y la más alta que dan los modelos, «día de malo a bueno». */
export const dayText = (low, high = low) => { const [a, b] = [dayWord(low), dayWord(high)]; return a === b ? `día ${a}` : `día de ${a} a ${b}`; };
/** Cómo se presenta el mejor día. Si es malo, se dice. */
export const bestLabel = ({ score }, { split }) => (levelOf(score) ? `Mejor día${split.score ? ', si se cumple' : ''}` : 'Semana floja. El día menos malo');
/** Cara de un día según su nota. Hueca y con borde discontinuo si los modelos no coinciden; con estrella, el mejor. `label` es para donde no haya un texto al lado. */
export const face = (score, { split, best, label } = {}) => el('span', { class: ['face', ['bad', 'fair', 'good'][levelOf(score)], split && 'split', best && 'best'].filter(Boolean).join(' '), role: label && 'img', 'aria-label': label },
  faceIcon(levelOf(score)), best && star(16));
/** Lo que está en duda un día: «0–31 cm de nieve y día de malo a bueno». Vacío si los modelos coinciden. */
export const doubt = ({ split, snow, score }) => [split.snow && `${span(snow, ' cm')} de nieve`, split.score && dayText(...score)].filter(Boolean).join(' y ');
/** Explica la línea punteada, en las caras y en las barras de nieve. */
export const doubtKey = () => el('span', { class: 'key' }, el('svg', { viewBox: '0 0 32 32', width: 16, height: 16, class: 'sample', 'aria-hidden': 'true' }, el('circle', { cx: 16, cy: 16, r: 14 })), 'Línea punteada: hay incertidumbre');

/** Nombre de la nieve de un día cuando no hay un título al lado que diga de qué se habla. */
export const snowName = ({ piste }) => (piste === 'insuficiente' ? 'Nieve insuficiente' : SNOW_TYPES[piste].name);

/** De un parte de antes de ayer no se puede decir si la estación está abierta. */
export const isRecent = (b) => b != null && leadOf(b.date) > -2;
/** «Abierta» o «Cerrada», si lo dice un parte reciente. */
export const status = (b) => isRecent(b) && b.open != null && el('span', { class: `status ${b.open ? 'open' : 'closed'}` }, b.open ? 'Abierta' : 'Cerrada');

const OLD_DAYS = 4;
const isOld = (date) => date != null && leadOf(date) <= -OLD_DAYS;
/**
 * Aviso de que lo que publica la estación puede estar atrasado, o null. Si falla la lectura no se culpa a la estación: de eso avisa la propia lectura.
 * Un espesor repetido no siempre está atrasado, así que se avisa pero se sigue usando.
 */
export function oldWarning(b, failed) {
  const reported = b.reportDate ?? (b.read ? null : b.date);
  if (!failed && isOld(reported)) return `La estación no actualiza su parte desde ${relDay(reported)}`;
  return hasDepth(b) && isOld(b.depthDate) ? `Espesor sin cambios desde hace ${-leadOf(b.depthDate)} días` : null;
}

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
