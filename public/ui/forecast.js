// Vista «Previsión»: la semana de un vistazo, el día elegido y, plegado, todo lo demás.
import { MODELS, AUTO } from '../lib/models.js';
import { SNOW_TYPES, POWDER, PART_DAYS } from '../lib/conditions.js';
import { PAUSE } from '../lib/openmeteo.js';
import { TIERS } from '../lib/report.js';
import { el, weekday, dayNum, dayName, longDay, relDay, when, num, span, cap, leadOf } from './dom.js';
import { ui, app, set, tier, modelOf, daysOf, dayOf, agreementOf, firmDates, rangeOf, defaultDate, bestOf, levelName, lastBulletin } from './state.js';
import { icon, skyIcon, star, moon, signal, SKY_NAMES } from './icons.js';
import { profile } from './profile.js';
import { bulletinBar } from './bulletin.js';
import { chip, doubt, doubtKey, fold, isRecent } from './common.js';

const cm = (x) => `${num(Math.round(x))}\u00a0cm`;

export function forecastView(f) {
  const dates = firmDates(f);
  if (!dates.includes(ui.date)) ui.date = defaultDate(dates);
  const day = dayOf(f, ui.date);
  return [
    bulletinBar(f),
    el('section', { class: 'card week' }, headline(f), strip(f, dates),
      el('p', { class: 'note' }, `Nieve nueva y nota a ${num(f.report.bands.find((b) => b.id === ui.band).elevation)} m`, ui.model !== AUTO && [`, según ${modelOf().name}. `, el('a', { href: '#ajustes' }, 'Cambiar')],
        dates.some((d) => dayOf(f, d)?.night) && el('span', { class: 'key' }, moon(), 'Nieva sobre todo de noche'),
        dates.some((d) => dayOf(f, d) && doubt(agreementOf(f, d))) && doubtKey())),
    el('div', { class: 'columns' },
      day ? dayCard(day, f) : el('section', { class: 'card' }, el('p', {}, `${modelOf().name} no llega al ${longDay(ui.date)}. Elige otro día u otro modelo.`)),
      el('div', {}, day && partsCard(day, f), day && offPiste(day), modelsCard(f), evolutionCard(f), trendCard(f))),
    footer(f)];
}

/** Lo primero que se lee: cuál es el mejor día y por qué. */
function headline(f) {
  const days = daysOf(f).filter((d) => tier(d.date) === 0);
  const best = bestOf(days);
  if (!best) return null;
  if (best.score < 45) {
    const hope = days.map((d) => agreementOf(f, d.date)).some((c) => c.split.score && c.score[1] >= 45);
    return el('p', { class: 'headline' }, el('b', {}, 'Semana floja'), `Ningún día pasa de ${best.score} sobre 100${hope ? ', pero los modelos no coinciden' : ''}.`);
  }
  const c = agreementOf(f, best.date);
  const why = [SNOW_TYPES[best.piste].name, best.snow >= 1 && `${cm(best.snow)} de nieve nueva${best.night ? ' por la noche' : ''}`, SKY_NAMES[best.sky].toLowerCase()].filter(Boolean).join(', ');
  return el('button', { type: 'button', class: 'headline', 'data-key': 'best', onclick: () => set({ date: best.date }) },
    el('span', { class: 'label' }, star(), c.split.score ? 'Mejor día, si se cumple' : 'Mejor día'), el('b', {}, cap(relDay(best.date).replace(/^el /, ''))), el('span', { class: 'why' }, why),
    doubt(c) && el('span', { class: 'why warn' }, icon('aviso', 18), `Los modelos no coinciden: ${doubt(c)}`));
}

/** Siete columnas que caben en el móvil sin desplazar. */
function strip(f, dates) {
  const days = dates.map((date) => dayOf(f, date));
  const best = bestOf(days.filter(Boolean));
  // La nieve del modelo elegido o, si no coinciden, la horquilla: relleno lo que dan todos y discontinuo hasta lo que da el que más
  const snow = days.map((d, i) => { const c = agreementOf(f, dates[i]); return !d ? [0, 0] : c.split.snow ? c.snow : [d.snow, d.snow]; });
  const max = Math.max(20, ...snow.map(([, high]) => high));
  return el('div', { class: 'strip', role: 'group', 'aria-label': 'Próximos días' }, dates.map((date, i) => {
    const d = days[i]; const c = agreementOf(f, date); const [low, high] = snow[i];
    const name = leadOf(date) === 0 ? 'Hoy' : cap(weekday(date));
    const label = d ? `${longDay(date)}: nota ${d.score}, ${levelName(d.score).toLowerCase()}. ${SKY_NAMES[d.sky]}, ${cm(d.snow)} de nieve nueva${d.night ? ', sobre todo de noche' : ''}${doubt(c) && `. Los modelos no coinciden: ${doubt(c)}`}` : `${longDay(date)}: sin datos de este modelo`;
    return el('button', { type: 'button', class: 'col', 'aria-pressed': String(date === ui.date), 'aria-label': label, 'data-key': date, onclick: () => set({ date }) },
      el('span', { class: 'dow' }, name), el('b', {}, dayNum(date)),
      d ? [skyIcon(d.sky, 30),
        el('span', { class: 'snowfall' }, high >= 0.5 && [d.night && moon(), el('span', { class: 'cm' }, el('span', {}, span([low, high].map(Math.round))), ' cm'),
          el('i', { class: c.split.snow && 'maybe', style: `height:${Math.max(3, (high / max) * 34)}px;--low:${(low / high) * 100}%` })]),
        chip(d.score, { split: c.split.score, best: d === best })]
        : el('span', { class: 'none' }, '–'));
  }));
}

function dayCard(d, f) {
  const c = agreementOf(f, d.date);
  const P = SNOW_TYPES[d.piste];
  const b = lastBulletin(f);
  const closed = leadOf(d.date) < 2 && isRecent(b) && b.open === false;
  const days = Object.fromEntries(f.report.bands.map(({ id }) => [id, dayOf(f, d.date, ui.model, id) ?? d]));
  const tile = (name, label, value, extra) => el('div', { class: 'tile' }, icon(name, 20), el('span', {}, label), el('b', {}, value), extra);
  return el('section', { class: 'card day', 'aria-label': longDay(d.date) },
    el('header', {},
      el('div', {}, el('p', { class: 'date' }, cap(leadOf(d.date) < 2 ? `${relDay(d.date)}, ${dayName(d.date)}` : longDay(d.date))),
        el('h2', {}, P.name), el('p', {}, d.reported ? `Según el parte de la estación. ${P.text}` : P.text)),
      el('div', { class: 'score' }, chip(d.score, { split: c.split.score }), el('span', {}, closed ? 'Estación cerrada' : [levelName(d.score), d.score < 65 && `: ${d.why}`]))),
    profile({ bands: f.report.bands, days, band: ui.band, onBand: (band) => set({ band }) }),
    el('div', { class: 'tiles' },
      tile('copo', 'Nieve nueva', cm(d.snow), d.night && el('small', {}, 'Sobre todo de noche')),
      tile('viento', d.gustKnown ? 'Rachas' : 'Rachas (estimadas)', `${d.gust} km/h`),
      tile('huellas', 'Fuera de pista', SNOW_TYPES[d.off].name),
      tile('brillo', 'Nieve virgen', POWDER[d.powder.level], el('span', { class: 'dots', 'aria-hidden': 'true' }, [1, 2, 3].map((i) => el('i', { class: i <= d.powder.level && 'on' }))))),
    (closed || d.notes.length > 0) && el('ul', { class: 'alerts' }, [closed && `La estación figura cerrada en su parte de ${relDay(b.date)}.`, ...d.notes].filter(Boolean).map((n) => el('li', {}, icon('aviso', 18), n))),
    el('p', { class: 'note reliability' }, signal(c.confidence), `Fiabilidad ${c.confidence}${doubt(c) && `: según el modelo, ${doubt(c)}`}`));
}

function partsCard(d, f) {
  const title = el('h3', {}, 'Noche previa, mañana y tarde');
  if (!d.parts.length) return el('section', { class: 'card' }, title, el('p', { class: 'note' }, `Este detalle solo se da para los próximos ${PART_DAYS} días: más allá los modelos no tienen datos suficientes por horas.`));
  const hours = { Noche: '18 a 6 h', 'Mañana': '6 a 12 h', Tarde: '12 a 18 h' };
  const row = (name, value, show = true) => show && el('tr', {}, el('th', { scope: 'row' }, name), d.parts.map((p) => el('td', {}, value(p))));
  const any = (key) => d.parts.some((p) => p[key]);
  const base = f.report.bands[0].elevation;
  const line = (x) => (x == null ? '–' : x < base ? `< ${num(base)} m` : `${num(x)} m`);
  return el('section', { class: 'card' }, title,
    el('table', { class: 'parts' },
      el('thead', {}, el('tr', {}, el('td', {}), d.parts.map((p) => el('th', { scope: 'col' }, p.name, el('small', {}, hours[p.name])))),
        el('tr', {}, el('td', {}), d.parts.map((p) => { const s = p.name === 'Noche' && p.sky === 'sol' ? 'luna' : p.sky; return el('td', {}, skyIcon(s, 40), el('small', {}, SKY_NAMES[s])); }))),
      el('tbody', {},
        row('Nieve', (p) => (p.snow ? el('b', {}, `${num(p.snow)} cm`) : '–')),
        row('Lluvia', (p) => (p.rain ? el('b', {}, `${num(p.rain)} mm`) : '–'), any('rain')),
        row('Cota nieve', (p) => line(p.snowLine), any('snowLine')),
        row('Temp.', (p) => span([p.tMin, p.tMax], '°')),
        row('Sensación', (p) => `${num(p.chill)}°`),
        row('Rachas', (p) => `${p.gustKnown ? '' : '≈ '}${p.gust} km/h`))));
}

function offPiste(d) {
  const O = SNOW_TYPES[d.off];
  const why = d.powder.why.length ? `: ${d.powder.why.join(' y ')}` : '';
  return fold('off', 'Fuera de pista', `${O.name}. Nieve virgen: ${POWDER[d.powder.level].toLowerCase()}.`, [
    el('p', {}, d.off === 'insuficiente' ? 'Hay menos de 30 cm de nieve natural.' : O.text),
    el('dl', {},
      el('dt', {}, 'Nieve sin transformar'), el('dd', {}, `Unos ${d.powder.cm} cm${why}`),
      el('dt', {}, 'Caída en 24 h'), el('dd', {}, `${d.fresh24} cm a las 10 h, ya asentada`),
      el('dt', {}, 'Caída en 72 h'), el('dd', {}, `${d.fresh72} cm`)),
    el('p', { class: 'note' }, 'Esta app no valora el riesgo de aludes: consulta el boletín oficial.')]);
}

function modelsCard(f) {
  const rows = MODELS.map((m) => [m, dayOf(f, ui.date, m.id)]);
  const known = rows.filter(([, d]) => d).map(([, d]) => d);
  if (!known.length) return null;
  const { snow, score } = agreementOf(f, ui.date);
  const max = Math.max(5, ...known.map((d) => d.snow));
  return fold('models', 'Qué dice cada modelo', `Nieve nueva: ${span(snow, ' cm')}. Nota: ${span(score)}.`, [
    el('ul', { class: 'models' }, rows.map(([m, d]) => el('li', {}, el('button', { type: 'button', 'aria-pressed': String(m.id === ui.model), 'data-key': `model-${m.id}`, onclick: () => set({ model: m.id }) },
      el('b', {}, m.name),
      d ? [el('span', { class: 'meter' }, el('i', { style: `width:${(d.snow / max) * 100}%` })), el('span', { class: 'n' }, `${num(d.snow)} cm`), chip(d.score), el('small', {}, `${SNOW_TYPES[d.piste].name}, rachas de ${d.gust} km/h`)]
        : el('small', {}, 'No llega a este día'))))),
    el('p', { class: 'note' }, 'Toca un modelo para usarlo en toda la app.')]);
}

const compared = new Map(); // estación -> capturas ya calculadas
let loading = null;
export const forgetCompared = () => compared.clear();
function evolutionCard(f) {
  const load = async () => {
    if (loading === f.id || compared.has(f.id)) return;
    loading = f.id;
    try { compared.set(f.id, await app.source.compare(f)); } catch (e) { ui.open.delete('evolution'); app.fail(e); }
    loading = null;
    app.render();
  };
  const runs = compared.get(f.id);
  if (!runs && ui.open.has('evolution')) load();
  const rows = (runs ?? []).map((r) => [r.fetchedAt, r.report.models[ui.model]?.[ui.band].find((d) => d.date === ui.date)]).filter(([, d]) => d);
  return fold('evolution', 'Cómo ha cambiado la previsión', 'Qué decían los últimos días sobre esta jornada.', !runs ? el('p', { class: 'note' }, 'Cargando…') : [
    rows.length < 2 && el('p', { class: 'note' }, 'Aún no hay días anteriores con los que comparar.'),
    rows.length > 0 && el('table', { class: 'data' }, el('thead', {}, el('tr', {}, ['Previsión del', 'Nieve', 'Espesor', 'Nota'].map((h, i) => el('th', { class: i && 'n' }, h)))),
      el('tbody', {}, rows.map(([at, d]) => el('tr', {}, el('td', {}, when(at)), el('td', { class: 'n' }, `${num(d.snow)} cm`), el('td', { class: 'n' }, `${d.depth} cm`), el('td', { class: 'n' }, chip(d.score))))))], load);
}

/** Más allá de 7 días: solo horquillas entre modelos, sin detalles que nadie puede saber. */
function trendCard(f) {
  const dates = [...new Set(MODELS.flatMap((m) => daysOf(f, m.id).map((d) => d.date)))].filter((d) => tier(d) > 0).sort();
  if (!dates.length) return null;
  const rows = dates.map((date) => [date, rangeOf(f, date, 'snow'), [rangeOf(f, date, 'tMin')[0], rangeOf(f, date, 'tMax')[1]]]);
  const max = Math.max(20, ...rows.map(([, [, b]]) => b));
  const pct = (x) => `${(x / max) * 100}%`;
  return fold('trend', 'Más adelante', `Del ${dayNum(dates[0])} al ${longDay(dates.at(-1)).replace(/^\S+ /, '')}: solo tendencia.`, [
    el('p', { class: 'note' }, 'La barra va de lo mínimo a lo máximo que dan los modelos. Sirve para saber si viene nieve, frío o calor, no para elegir el día.'),
    [1, 2].map((t) => { const own = rows.filter(([d]) => tier(d) === t); return own.length > 0 && el('div', { class: `trend t${t}` }, el('h4', {}, `${TIERS[t].name}: días ${TIERS[t - 1].days + 1} a ${TIERS[t].days}`),
      own.map(([date, s, temp]) => el('div', { class: 'row' }, el('span', {}, `${cap(weekday(date))} ${dayNum(date)}`),
        el('span', { class: 'range' }, el('i', { style: `left:${pct(s[0])};width:max(6px, ${pct(s[1] - s[0])})` })), el('b', {}, span(s, ' cm')), el('small', {}, span(temp, '°'))))); }),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: ui.long, 'data-key': 'long', onchange: (e) => set({ long: e.target.checked }) }), 'Ver también los días 11 a 15, muy inciertos')]);
}

function footer(f) {
  const fresh = !f.live && Date.now() - Date.parse(f.fetchedAt) < PAUSE;
  return el('footer', {},
    el('p', {}, `Previsión del ${when(f.fetchedAt)}${f.live ? ', pedida desde tu navegador' : ''}. `, !fresh && el('button', { type: 'button', class: 'link', onclick: () => app.act('Actualizando…', () => app.source.refresh(f.id)) }, 'Actualizar')),
    f.error && el('p', {}, `La última descarga del servidor falló: ${f.error}.`),
    el('p', {}, 'Meteorología de ', el('a', { href: 'https://open-meteo.com/' }, 'Open-Meteo'), '. Estimación orientativa: no valora el riesgo de aludes.'));
}
