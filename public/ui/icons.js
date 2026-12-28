// Iconos dibujados aquí para que se vean igual en todos los móviles. Los colores están en style.css.
import { el } from './dom.js';

const path = (d, cls, transform) => el('path', { d, class: cls, transform });
const cloud = (move) => path('M10.5 22a5.5 5.5 0 0 1-.7-10.96A7.5 7.5 0 0 1 24 12.6a4.75 4.75 0 0 1-.5 9.4z', 'i-cloud', move);
const flake = (x, y, r = 2.7) => path(`M${x - r} ${y}h${2 * r}M${x - r / 2} ${y - r * 0.87}l${r} ${r * 1.74}M${x + r / 2} ${y - r * 0.87}l${-r} ${r * 1.74}`, 'i-flake');
const drop = (x, y) => path(`M${x} ${y}l-1.5 4.2`, 'i-drop');
const sun = (x, y, r, move) => el('g', { class: 'i-sun', transform: move }, el('circle', { cx: x, cy: y, r }),
  Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; const p = (k) => `${(x + Math.cos(a) * r * k).toFixed(1)} ${(y + Math.sin(a) * r * k).toFixed(1)}`; return path(`M${p(1.5)}L${p(1.95)}`); }));
const UP = 'translate(0 -5)';

const DRAW = {
  sol: () => [sun(16, 16, 6)],
  luna: () => [path('M21.5 19.8A9 9 0 0 1 12.2 7.6a9 9 0 1 0 9.3 12.2z', 'i-moon')],
  intervalos: () => [sun(20.5, 11, 4.4), cloud('translate(-2.5 3.5)')],
  nublado: () => [cloud()],
  niebla: () => [cloud(UP), path('M7 21.5h18M10 25.5h12', 'i-fog')],
  nieve_debil: () => [cloud(UP), flake(12, 23.5), flake(20, 23.5)],
  nevada: () => [cloud(UP), flake(9, 22.5), flake(16, 26), flake(23, 22.5)],
  ventisca: () => [cloud(UP), path('M5 21.5h10.5M8 26h13a2.2 2.2 0 1 1-2.2 2.2', 'i-wind'), flake(22, 21)],
  lluvia: () => [cloud(UP), drop(11.5, 20.5), drop(17, 23), drop(22.5, 20.5)],
  mixto: () => [cloud(UP), drop(12.5, 21.5), flake(20, 24)],
  sin_dato: () => [path('M12 16h8', 'i-fog')],
};
export const SKY_NAMES = {
  sol: 'Despejado', luna: 'Despejado', intervalos: 'Intervalos nubosos', nublado: 'Nublado', niebla: 'Nube baja o niebla', nieve_debil: 'Nieve débil',
  nevada: 'Nevada', ventisca: 'Ventisca', lluvia: 'Lluvia', mixto: 'Lluvia y nieve', sin_dato: 'Sin dato de nubes',
};
/** Icono del tiempo. Es decorativo: el texto o la etiqueta van aparte. */
export const skyIcon = (sky, size = 32) => el('svg', { viewBox: '0 0 32 32', width: size, height: size, class: 'sky', 'aria-hidden': 'true' }, DRAW[sky]());

const LINES = {
  prevision: 'M4 6.5h16v13H4zM4 10.5h16M8 4v4M16 4v4M8 14.5h3M13 14.5h3',
  parte: 'M6 4.5h12v16H6zM9 9h6M9 12.5h6M9 16h3.5',
  estaciones: 'M2.5 19 9 7l4.2 7.4L15.5 11l6 8z',
  ajustes: 'M4 7.5h8M17 7.5h3M4 16.5h3M12 16.5h8M17 7.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM12 16.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  copo: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5',
  viento: 'M3 9h11a2.8 2.8 0 1 0-2.8-2.8M3 13.5h15a2.8 2.8 0 1 1-2.8 2.8M3 18h7',
  huellas: 'M8 3c6 3.5 6 6 1.5 9s-3.5 6 2.5 9M13 3c6 3.5 6 6 1.5 9s-3.5 6 2.5 9',
  brillo: 'M12 3.5l2 6.5 6.5 2-6.5 2-2 6.5-2-6.5-6.5-2 6.5-2z',
  aviso: 'M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.2',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.5v.2',
  abrir: 'm9 5 7 7-7 7',
  fuera: 'M9 5H5v14h14v-4M13 5h6v6M19 5l-8.5 8.5',
};
export const icon = (name, size = 24) => el('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'line', 'aria-hidden': 'true' }, path(LINES[name]));
export const star = (size = 14) => el('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'star', 'aria-hidden': 'true' }, path('m12 2.5 2.9 6.2 6.8.8-5 4.7 1.3 6.7-6-3.3-6 3.3 1.3-6.7-5-4.7 6.8-.8z'));
export const moon = (size = 11) => el('svg', { viewBox: '7 7 18 18', width: size, height: size, class: 'sky', 'aria-hidden': 'true' }, DRAW.luna());
const MOUTHS = ['M9.8 23.6a7 7 0 0 1 12.4 0', 'M10 21h12', 'M8.6 18.2h14.8a7.4 7.4 0 0 1-14.8 0z']; // triste, seria y sonriente
/** Cara de un día malo (0), regular (1) o bueno (2). El tamaño y los colores están en style.css. */
export const faceIcon = (level) => el('svg', { viewBox: '0 0 32 32', 'aria-hidden': 'true' }, el('circle', { cx: 16, cy: 16, r: 14.7 }),
  [11.4, 20.6].map((cx) => el('ellipse', { cx, cy: 12.6, rx: 1.9, ry: 2.5 })), path(MOUTHS[level], level === 2 ? 'grin' : 'mouth'));
/** Barras de cobertura para la fiabilidad: baja, media o alta. */
export function signal(level) {
  const on = { baja: 1, media: 2, alta: 3 }[level];
  return el('svg', { viewBox: '0 0 16 14', width: 16, height: 14, class: 'signal', 'aria-hidden': 'true' }, [0, 1, 2].map((i) => el('rect', { x: i * 6, y: 9 - i * 4.5, width: 4, height: 5 + i * 4.5, rx: 1, class: i < on ? 'on' : 'off' })));
}
