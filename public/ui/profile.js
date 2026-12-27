// Dibujo de la ladera: la capa blanca tiene el grosor de la nieve a cada altitud.
import { el, num, span } from './dom.js';
import { skyIcon, SKY_NAMES } from './icons.js';

const W = 360; const H = 212;
const X = { base: 58, media: 180, cima: 302 };
const LOW = 188; const RISE = 96; // posición de la base y desnivel, en puntos del dibujo
const NAMES = { base: 'Base', media: 'Media', cima: 'Cima' };
const SKY = { // color de arriba y de abajo
  sol: ['#2a6fc0', '#8cc0ee'], intervalos: ['#3a6ea8', '#9dbdd8'], nublado: ['#566475', '#98a6b4'], niebla: ['#66717c', '#aab3bb'], sin_dato: ['#566475', '#98a6b4'],
  nieve_debil: ['#4d5f77', '#96a7ba'], nevada: ['#43546b', '#8b9db3'], ventisca: ['#3d4b60', '#8293a8'], lluvia: ['#405064', '#74869a'], mixto: ['#405064', '#7f91a6'],
};

/** Altura del terreno en el dibujo. La nieve suaviza a medias las ondas del suelo (`bump` 0,5). */
function ground(x, bump = 1) {
  if (x <= X.base) return LOW + (X.base - x) * 0.12;
  if (x >= X.cima) return LOW - RISE + (x - X.cima) * 0.55;
  const t = (x - X.base) / (X.cima - X.base);
  const wave = Math.sin(2 * Math.PI * t) ** 2; // sin ondas justo en las tres altitudes
  return LOW - RISE * t + bump * wave * (3 * Math.sin(x / 13) + 1.5 * Math.sin(x / 5.3));
}
/** Valor de cada punto de la ladera a partir de los de las tres altitudes. */
function along(x, v) {
  if (x <= X.base) return v.base;
  if (x >= X.cima) return v.cima;
  const [a, b] = x < X.media ? ['base', 'media'] : ['media', 'cima'];
  return v[a] + ((x - X[a]) / (X[b] - X[a])) * (v[b] - v[a]);
}
/** Copos repartidos por el cielo, sin pisar el texto de la esquina. */
const flakes = (n) => Array.from({ length: n }, (_, i) => [(i * 73 + 17) % W, 8 + ((i * 47) % 150), 1 + (i % 3) * 0.4])
  .filter(([x, y]) => x > 200 || y > 58).map(([cx, cy, r]) => el('circle', { cx, cy, r }));
const pairs = (ps) => ps.map(([x, y]) => `${x} ${y.toFixed(1)}`).join('L');

/**
 * `bands` son las altitudes de la estación y `days` el resumen de ese día en cada una.
 * Al tocar una altitud se llama a `onBand`.
 */
export function profile({ bands, days, band, onBand }) {
  const depth = Object.fromEntries(bands.map((b) => [b.id, days[b.id].depth]));
  const fresh = Object.fromEntries(bands.map((b) => [b.id, Math.min(days[b.id].fresh24, days[b.id].depth)]));
  const scale = Math.min(0.32, 40 / Math.max(1, ...Object.values(depth)));
  const xs = Array.from({ length: W / 4 + 1 }, (_, i) => i * 4);
  const top = (x) => Math.min(ground(x), ground(x, 0.5) - along(x, depth) * scale);
  const terrain = xs.map((x) => [x, ground(x)]);
  const surface = xs.map((x) => [x, top(x)]);
  const old = xs.map((x) => [x, Math.min(ground(x), top(x) + along(x, fresh) * scale)]);
  const layer = (up, down) => `M${pairs(up)}L${pairs([...down].reverse())}z`;

  const d = days[band];
  const [c1, c2] = SKY[d.sky];
  const lines = d.parts.map((p) => p.snowLine).filter((x) => x != null);
  const limit = d.snow >= 1 && lines.length ? Math.max(...lines) : null;
  const [lo, hi] = [bands[0].elevation, bands.at(-1).elevation];
  const yLimit = limit > lo && limit < hi ? LOW - (RISE * (limit - lo)) / (hi - lo) : null;
  const id = `sky-${d.sky}`;
  const falling = ['nieve_debil', 'nevada', 'ventisca', 'mixto'].includes(d.sky);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' },
    el('defs', {}, el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, el('stop', { offset: 0, 'stop-color': c1 }), el('stop', { offset: 1, 'stop-color': c2 }))),
    el('rect', { width: W, height: H, fill: `url(#${id})` }),
    el('path', { d: `M0 150L44 118 78 136 128 84 160 108 206 62 246 92 290 58 360 104V${H}H0z`, fill: '#fff', opacity: 0.13 }),
    falling && el('g', { fill: '#fff', opacity: 0.75 }, flakes(d.sky === 'nieve_debil' ? 16 : 34)),
    el('path', { d: `M0 ${H}L${pairs(terrain)}L${W} ${H}z`, class: 'rock' }),
    el('path', { d: layer(old, terrain), class: 'pack' }),
    el('path', { d: layer(surface, old), class: 'fresh' }),
    yLimit && el('line', { x1: 0, x2: W, y1: yLimit, y2: yLimit, class: 'limit' }));

  const at = (x, y) => `left:${(x / W) * 100}%;top:${(y / H) * 100}%`;
  return el('div', { class: 'profile' }, svg,
    el('div', { class: 'weather' }, skyIcon(d.sky, 44), el('div', {}, el('b', {}, SKY_NAMES[d.sky]), el('span', {}, span([d.tMin, d.tMax], ' °C')))),
    yLimit && el('span', { class: 'limit-label' }, el('i'), `Cota de nieve: hasta ${num(limit)} m`),
    bands.map((b) => el('button', {
      type: 'button', class: 'pin', style: at(X[b.id], top(X[b.id]) - 7), 'aria-pressed': String(b.id === band), 'data-key': `band-${b.id}`,
      'aria-label': `${NAMES[b.id]}, ${num(b.elevation)} metros: ${depth[b.id]} centímetros de nieve`, onclick: () => onBand(b.id),
    }, el('b', {}, `${num(depth[b.id])} cm`), el('span', {}, `${NAMES[b.id]} ${num(b.elevation)} m`))));
}
