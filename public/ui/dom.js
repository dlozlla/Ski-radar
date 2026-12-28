// Crear elementos y dar formato a fechas y números.
import { todayLocal } from '../lib/resorts.js';

const SVG = new Set(['svg', 'path', 'rect', 'line', 'text', 'circle', 'ellipse', 'g', 'defs', 'linearGradient', 'stop']);
export const $ = (s) => document.querySelector(s);
/** Crea un elemento. Los textos siempre entran como nodos de texto, nunca como HTML. */
export function el(tag, props = {}, ...kids) {
  const n = SVG.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat(3).filter((x) => x != null && x !== false && x !== ''));
  return n;
}

const utc = (d) => new Date(`${d}T12:00Z`);
const fmt = (o) => { const f = new Intl.DateTimeFormat('es-ES', { ...o, timeZone: 'UTC' }); return (d) => f.format(utc(d)); };
export const weekday = fmt({ weekday: 'short' });
export const dayNum = fmt({ day: 'numeric' });
export const dayName = (d) => `${fmt({ weekday: 'long' })(d)} ${dayNum(d)}`;
export const shortDay = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
export const longDay = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
export const when = (iso) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
/** Número con coma decimal y signo menos tipográfico. */
export const num = (x) => x.toLocaleString('es-ES').replace('-', '−');
/** Horquilla: «3–8 cm», o un solo valor si coinciden. Con negativos usa «a» para no confundir los signos. No se parte al final de una línea. */
export const span = ([a, b], unit = '') => (a === b ? num(a) : `${num(a)}${a < 0 ? ' a ' : '–\u2060'}${num(b)}`) + unit.replace(' ', '\u00a0');
/** Días que faltan para una fecha: 0 es hoy. */
export const leadOf = (date) => Math.round((utc(date) - utc(todayLocal())) / 864e5);
/** «hoy», «mañana», «ayer», «el jueves 31» o, si hace más de seis días, «el 28 de noviembre». */
export const relDay = (date) => ({ '-1': 'ayer', 0: 'hoy', 1: 'mañana' })[leadOf(date)] ?? `el ${leadOf(date) < -6 ? fmt({ day: 'numeric', month: 'long' })(date) : dayName(date)}`;
