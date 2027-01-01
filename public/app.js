// Arranque, navegación entre pestañas y carga de datos. Cada vista está en ui/.
import { remote, demo } from './source.js';
import { $, el } from './ui/dom.js';
import { app, data, ui, set, current, BAND } from './ui/state.js';
import { icon } from './ui/icons.js';
import { forecastView, forgetCompared } from './ui/forecast.js';
import { bulletinView } from './ui/bulletin.js';
import { resortsView, welcomeView, closePicker } from './ui/resorts.js';
import { settingsView } from './ui/settings.js';
import { hideTip } from './ui/charts.js';

const source = new URLSearchParams(location.search).has('demo') ? demo : remote;
const TABS = { prevision: 'Previsión', parte: 'Parte', estaciones: 'Estaciones', ajustes: 'Ajustes' };
const tab = () => (location.hash.slice(1) in TABS ? location.hash.slice(1) : 'prevision');

function render() {
  if (!current()) ui.resort = data.followed[0]?.resort.id ?? null;
  const f = current(); const view = tab();
  if (view === 'estaciones') ui.band = BAND; // se comparan todas a su altura media
  const key = document.activeElement?.dataset.key;
  hideTip();
  $('#title').replaceChildren(title(view, f));
  $('#view').replaceChildren(...content(view, f).flat().filter(Boolean));
  $('#tabs').hidden = !f;
  $('#tabs').replaceChildren(...Object.entries(TABS).map(([id, name]) => el('a', { href: `#${id}`, 'aria-current': id === view && 'page' }, icon(id), name)));
  // Al volver a pintar se pierde el foco: se devuelve a quien lo tenía
  if (key) document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

function content(view, f) {
  if (!f) return [welcomeView()];
  if (view === 'ajustes') return settingsView();
  if (view === 'estaciones') return resortsView();
  if (view === 'parte') return bulletinView(f);
  if (f.report) return forecastView(f);
  return [el('section', { class: 'card' }, el('h2', {}, 'Aún no hay previsión'),
    el('p', {}, f.pending ? 'Está en cola: se descargará en los próximos minutos.' : f.error ? `La última descarga falló: ${f.error}. Se reintentará en una hora.` : 'Se descargará en los próximos minutos.'),
    el('button', { type: 'button', onclick: () => app.act('Descargando…', () => source.refresh(f.id)) }, 'Descargar ahora'))];
}

/** Nombre de la estación; con varias, un desplegable para cambiar sin salir de la vista. */
function title(view, f) {
  if (!f) return el('h1', {}, 'Ski Radar');
  if (view === 'estaciones' || view === 'ajustes') return el('h1', {}, view === 'ajustes' ? 'Ajustes' : 'Mis estaciones');
  if (data.followed.length < 2) return el('h1', {}, f.resort.name);
  return el('h1', {}, el('select', { 'aria-label': 'Estación', 'data-key': 'resort', onchange: (e) => set({ resort: e.target.value }) },
    data.followed.map((x) => el('option', { value: x.resort.id, selected: x === f }, x.resort.name))), icon('abrir', 20));
}

function say(text) { $('#status').textContent = text; }
const fail = (e) => say(`No se ha podido completar: ${e.message}`);
/** Hace un cambio y vuelve a cargar los datos. */
async function act(message, fn) {
  say(message);
  document.body.setAttribute('aria-busy', 'true');
  try { await fn(); await load(); say(''); } catch (e) { fail(e); }
  document.body.removeAttribute('aria-busy');
}

let retry; let loadedAt = 0;
async function load() {
  data.followed = await source.load();
  loadedAt = Date.now();
  forgetCompared();
  render();
  clearTimeout(retry);
  if (data.followed.some((f) => f.pending)) retry = setTimeout(refreshScreen, 2 * 60e3);
}

async function start() {
  say('Cargando…');
  try { await load(); say(''); } catch (e) {
    say('');
    $('#view').replaceChildren(el('section', { class: 'card' }, el('h2', {}, 'No se han podido cargar los datos'), el('p', {}, `Motivo: ${e.message}.`), el('button', { type: 'button', onclick: start }, 'Reintentar')));
  }
}
// Refresca la pantalla sin interrumpir a quien esté rellenando el parte
function refreshScreen() {
  if (!document.hidden && !document.activeElement?.closest('form')) load().catch(() => {});
  else if (data.followed.some((f) => f.pending)) retry = setTimeout(refreshScreen, 2 * 60e3);
}

Object.assign(app, { source, act, fail, render });
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
addEventListener('scroll', hideTip, { passive: true });
// Al volver a la app después de un rato, datos nuevos
document.addEventListener('visibilitychange', () => { if (Date.now() - loadedAt > 10 * 60e3) refreshScreen(); });
$('#picker').addEventListener('close', closePicker);
$('#demo').hidden = !source.demo;
start();
setInterval(refreshScreen, 30 * 60e3);
