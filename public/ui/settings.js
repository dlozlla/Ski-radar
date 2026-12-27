// Vista «Ajustes».
import { MODELS } from '../lib/models.js';
import { RESORTS } from '../lib/resorts.js';
import { el } from './dom.js';
import { app, set, ui } from './state.js';

export function settingsView(logout) {
  const sources = [...new Map(RESORTS.filter((r) => r.bulletin).map((r) => [r.bulletin.name, r.bulletin])).values()];
  return [
    el('section', { class: 'card' }, el('h3', {}, 'Modelo de predicción'), el('p', { class: 'note' }, 'Automático va bien para casi todo. Cambiarlo afecta a todas las notas, gráficas y estados de la nieve.'),
      el('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'Modelo de predicción' }, MODELS.map((m) => el('label', {}, el('input', { type: 'radio', name: 'model', value: m.id, checked: m.id === ui.model, 'data-key': `set-${m.id}`, onchange: () => set({ model: m.id }) }),
        el('span', {}, el('b', {}, m.name), ` ${m.org}`, el('small', {}, m.note)))))),
    el('section', { class: 'card' }, el('h3', {}, 'Plazo'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: ui.long, 'data-key': 'set-long', onchange: (e) => set({ long: e.target.checked }) }), 'Ver también los días 11 a 15, muy inciertos')),
    el('section', { class: 'card' }, el('h3', {}, 'De dónde salen los datos'),
      el('p', {}, 'La meteorología es de ', el('a', { href: 'https://open-meteo.com/' }, 'Open-Meteo'), ' (CC BY 4.0). El espesor y el tipo de nieve los estima esta app hora a hora, y se corrigen con el parte de la estación.'),
      el('p', {}, 'Los partes se leen de ', sources.map((s, i) => [i > 0 && ' y ', el('a', { href: s.home ?? s.url }, s.name), s.license && ` (${s.license})`]), ', y se traducen a los tipos de nieve de la app.'),
      el('p', { class: 'note' }, 'La nota mezcla la nieve (60 %) y el tiempo (40 %), y baja si hay poco espesor o viento fuerte. No valora el riesgo de aludes.')),
    !app.source.demo && el('button', { type: 'button', class: 'wide ghost', onclick: logout }, 'Cerrar sesión')];
}
