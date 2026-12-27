// Gráfica de espesor: la última semana, ya corregida con los partes, y los próximos días.
import { el, $, num, cap, weekday, dayNum, shortDay, longDay, leadOf } from './dom.js';
import { mergeBulletins } from '../lib/report.js';
import { ui, tier } from './state.js';

const W = 340; const H = 200; const L = 30; const R = 8; const T = 12; const B = 34;
const COLORS = { cima: 'var(--s3)', media: 'var(--s2)', base: 'var(--s1)' };

export const hideTip = () => { $('#tip').hidden = true; };
/** Muestra un recuadro con los datos al tocar, pasar por encima o llegar con el teclado. */
function hover(content) {
  const show = (e) => {
    const [title, rows] = content(); const tip = $('#tip');
    tip.replaceChildren(el('div', { class: 'note' }, title), ...rows.map(([color, value, label]) => el('div', {}, el('i', { style: `background:${color}` }), el('b', {}, value), ` ${label}`)));
    tip.hidden = false;
    const r = e.currentTarget.getBoundingClientRect(); const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 8)}px`;
  };
  return { onpointerenter: show, onfocus: show, onclick: show, onpointerleave: hideTip, onblur: hideTip };
}

export function depthChart(f) {
  const series = ['cima', 'media', 'base'].map((id) => {
    const next = (f.report.models[ui.model]?.[id] ?? []).filter((d) => tier(d.date) === 0);
    return { id, points: next.length ? [...f.report.trail[id], ...next] : [], elevation: f.report.bands.find((b) => b.id === id).elevation };
  });
  const dates = series[0].points.map((p) => p.date);
  if (dates.length < 2) return el('p', { class: 'note' }, 'Sin datos de este modelo.');
  const max = Math.max(...series.flatMap((s) => s.points.map((p) => p.depth)));
  const step = [5, 10, 20, 25, 50, 100, 200].find((s) => max / s <= 4) ?? 500;
  const top = Math.max(step, Math.ceil(max / step) * step);
  const slot = (W - L - R) / dates.length;
  const x = (i) => L + slot * (i + 0.5); const y = (v) => T + (H - T - B) * (1 - v / top);
  const today = dates.findIndex((d) => leadOf(d) === 0);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Espesor por altitud', class: 'chart' });
  for (let v = 0; v <= top; v += step) svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: v ? 'var(--grid)' : 'var(--axis)' }), el('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, num(v)));
  if (today > 0) svg.append(el('rect', { x: x(today), y: T, width: W - R - x(today), height: H - T - B, fill: 'var(--s1)', opacity: 0.07 }));
  dates.forEach((d, i) => { if ((i - Math.max(0, today)) % 2 === 0) svg.append(el('text', { x: x(i), y: H - 18, 'text-anchor': 'middle' }, i === today ? 'Hoy' : cap(weekday(d))), el('text', { x: x(i), y: H - 4, 'text-anchor': 'middle' }, dayNum(d))); });
  let dots = 0;
  for (const s of series) {
    svg.append(el('path', { d: `M${s.points.map((p, i) => `${x(i)} ${y(p.depth)}`).join('L')}`, fill: 'none', stroke: COLORS[s.id], 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    // Puntos: lo que decía el parte (mínimo en la base, máximo en la cima)
    if (s.id === 'media') continue;
    for (const b of mergeBulletins(f.bulletins)) {
      const i = dates.indexOf(b.date); const cm = s.id === 'base' ? b.min : b.max;
      if (i < 0 || cm == null) continue;
      dots++;
      svg.append(el('circle', { cx: x(i), cy: y(cm), r: 4, fill: COLORS[s.id], stroke: 'var(--surface)', 'stroke-width': 2 }));
    }
  }
  dates.forEach((date, i) => {
    const rows = series.map((s) => [COLORS[s.id], `${s.points[i].depth} cm`, `${s.id}, ${num(s.elevation)} m`]);
    svg.append(el('rect', { x: x(i) - slot / 2, y: T, width: slot, height: H - T - B, fill: 'transparent', tabindex: 0, 'aria-label': `${longDay(date)}: ${rows.map((r) => `${r[2]}, ${r[1]}`).join('; ')}`, ...hover(() => [shortDay(date), rows]) }));
  });
  return el('div', {}, svg, el('div', { class: 'legend' }, series.map((s) => el('span', {}, el('i', { style: `background:${COLORS[s.id]}` }), `${cap(s.id)}, ${num(s.elevation)} m`))),
    el('p', { class: 'note' }, dots > 0 && 'Los puntos son los espesores del parte. ', 'La zona sombreada es previsión.'));
}
