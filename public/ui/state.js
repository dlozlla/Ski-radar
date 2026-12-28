// Estado de la interfaz y consultas sobre los datos cargados.
import { MODELS, AUTO } from '../lib/models.js';
import { TIERS, tierOf, agreement } from '../lib/report.js';
import { todayLocal, timeLocal } from '../lib/resorts.js';
import { leadOf } from './dom.js';

const KEY = 'ski-radar';
const SAVED = ['model', 'band', 'long', 'resort'];
const pick = (o) => Object.fromEntries(SAVED.filter((k) => o?.[k] != null).map((k) => [k, o[k]]));
const saved = (() => { try { return pick(JSON.parse(localStorage.getItem(KEY))); } catch { return {}; } })();

/** `open` recuerda qué apartados están desplegados al volver a pintar. */
export const ui = { model: AUTO, band: 'media', long: false, resort: null, ...saved, date: null, open: new Set() };
if (!MODELS.some((m) => m.id === ui.model)) ui.model = AUTO;
export const data = { followed: [] };
/** Lo rellena app.js: de dónde salen los datos y cómo hacer cambios. */
export const app = { source: null, act: null, fail: null, render: null };

export function set(change) {
  Object.assign(ui, change);
  try { localStorage.setItem(KEY, JSON.stringify(pick(ui))); } catch { /* sin almacenamiento */ }
  app.render();
}

export const tier = (date) => tierOf(leadOf(date));
const horizon = () => TIERS[ui.long ? 2 : 1].days;
export const current = () => data.followed.find((f) => f.resort.id === ui.resort);
export const modelOf = (id = ui.model) => MODELS.find((m) => m.id === id);

// Una captura de anoche empieza ayer: se ocultan los días ya pasados y los que quedan fuera del plazo elegido
export const daysOf = (f, model = ui.model, band = ui.band) => (f?.report?.models[model]?.[band] ?? [])
  .filter((d) => leadOf(d.date) >= 0 && leadOf(d.date) < horizon());
export const dayOf = (f, date, model, band) => daysOf(f, model, band).find((d) => d.date === date);
/** Si los demás modelos apoyan lo que se ve un día, con el modelo y a la altitud elegidos. */
export const agreementOf = (f, date) => agreement(f.report.models, ui.band, date, leadOf(date), ui.model);
/** Días con detalle completo que da algún modelo. */
export const firmDates = (f) => [...new Set(MODELS.flatMap((m) => daysOf(f, m.id).map((d) => d.date)))].filter((d) => tier(d) === 0).sort();

/** Mínimo y máximo entre los modelos que llegan a ese día. Sin decimales: no hay tanta precisión. */
export function rangeOf(f, date, key) {
  const v = MODELS.map((m) => dayOf(f, date, m.id)?.[key]).filter((x) => x != null);
  return [Math.round(Math.min(...v)), Math.round(Math.max(...v))];
}

/** El día que interesa al abrir: a partir de las 17 h, con los remontes parados, es mañana. */
export function defaultDate(dates) {
  const today = todayLocal();
  const next = timeLocal() >= '17:00' ? dates.find((d) => d > today) : null;
  return next ?? dates[0] ?? null;
}
export const bestOf = (days) => {
  const from = defaultDate(days.map((d) => d.date));
  return days.filter((d) => d.date >= from).reduce((a, b) => (a && a.score >= b.score ? a : b), null);
};

const LEVELS = [[80, 'Excelente'], [65, 'Buena'], [45, 'Aceptable'], [25, 'Floja'], [0, 'Mala']];
const levelOf = (score) => LEVELS.findIndex(([min]) => score >= min);
export const levelName = (score) => LEVELS[levelOf(score)][1];
/** Clase de color de una nota, de lv0 (mala) a lv4 (excelente). */
export const levelClass = (score) => `lv${4 - levelOf(score)}`;
/** El parte automático más reciente. */
export const lastBulletin = (f) => f?.bulletins?.[0] ?? null;
