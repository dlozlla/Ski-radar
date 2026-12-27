import { MODELS } from './lib/models.js';
import { SNOW_TYPES, POWDER, REPORT_TYPES, PART_DAYS } from './lib/conditions.js';
import { TIERS, tierOf } from './lib/report.js';
import { RESORTS, AREAS, todayLocal } from './lib/resorts.js';
import { remote, demo, LoginNeeded } from './source.js';

const source = new URLSearchParams(location.search).has('demo') ? demo : remote;
const $ = (s) => document.querySelector(s);
/** Crea un elemento. Los textos siempre entran como nodos de texto, nunca como HTML. */
function el(tag, props = {}, ...kids) {
  const svg = ['svg', 'path', 'rect', 'line', 'text', 'circle', 'g'].includes(tag);
  const n = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((x) => x != null && x !== false));
  return n;
}
const SKY = {
  sol: ['☀️', 'Despejado'], intervalos: ['⛅', 'Intervalos nubosos'], nublado: ['☁️', 'Nublado'], niebla: ['🌫️', 'Nube baja o niebla'],
  nieve_debil: ['🌨️', 'Nieve débil'], nevada: ['❄️', 'Nevada'], ventisca: ['🌬️', 'Ventisca'], lluvia: ['🌧️', 'Lluvia'], sin_dato: ['', 'Sin dato de nubes'], mixto: ['🌧️', 'Lluvia y nieve'],
};
const LEVELS = [[80, 'Excelente'], [65, 'Buena'], [45, 'Aceptable'], [25, 'Floja'], [0, 'Mala']];
const levelOf = (s) => LEVELS.findIndex(([m]) => s >= m);
const q = (s) => `q${4 - levelOf(s)}`;
const BAND_COLORS = { base: 'var(--s1)', media: 'var(--s2)', cima: 'var(--s3)' };

const utc = (d) => new Date(`${d}T12:00Z`);
const fmt = (o) => { const f = new Intl.DateTimeFormat('es-ES', { ...o, timeZone: 'UTC' }); return (d) => f.format(utc(d)); };
const weekday = fmt({ weekday: 'short' }); const dayNum = fmt({ day: 'numeric' });
const shortDay = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const longDay = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const when = (iso) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const num = (x) => x.toLocaleString('es-ES');
const cap = (s) => s[0].toUpperCase() + s.slice(1);

let followed = [];
const saved = (() => { try { return JSON.parse(localStorage.getItem('ski-radar')) ?? {}; } catch { return {}; } })();
const ui = { model: 'best_match', band: 'media', long: false, resort: null, date: null, ...saved, date: null };
const persist = () => { try { localStorage.setItem('ski-radar', JSON.stringify({ model: ui.model, band: ui.band, long: ui.long, resort: ui.resort })); } catch { /* sin almacenamiento */ } };

const modelName = (id) => MODELS.find((m) => m.id === id).name;
const snow = (k) => SNOW_TYPES[k];
const leadOf = (date) => Math.round((utc(date) - utc(todayLocal())) / 864e5);
const tier = (date) => tierOf(leadOf(date));
const horizon = () => TIERS[ui.long ? 2 : 1].days;
// Una captura de anoche empieza ayer: se ocultan los días ya pasados y los que quedan fuera del plazo elegido
const daysOf = (f, model = ui.model, band = ui.band) => (f?.report?.models[model]?.[band] ?? []).filter((d) => leadOf(d.date) >= 0 && leadOf(d.date) < horizon());
/** Mínimo y máximo entre los modelos que llegan a ese día, incluido el elegido. */
function rangeOf(f, date, key) {
  const v = MODELS.map((m) => daysOf(f, m.id).find((d) => d.date === date)?.[key]).filter((x) => x != null);
  return [Math.round(Math.min(...v)), Math.round(Math.max(...v))]; // sin decimales: no hay tanta precisión
}
const span = ([a, b], unit = '') => `${a === b ? num(a) : `${num(a)}–${num(b)}`}${unit}`;
const current = () => followed.find((f) => f.resort.id === ui.resort);

function set(change) { Object.assign(ui, change); persist(); render(); }

function fail(e) {
  if (e instanceof LoginNeeded) { showLogin(true); return; }
  $('#status').textContent = `No se ha podido completar: ${e.message}`;
}
/** Hace un cambio y vuelve a cargar los datos. */
async function act(message, fn) {
  $('#status').textContent = message;
  document.body.setAttribute('aria-busy', 'true'); $('main').classList.add('busy');
  try { await fn(); await load(); $('#status').textContent = ''; } catch (e) { fail(e); }
  document.body.removeAttribute('aria-busy'); $('main').classList.remove('busy');
}

function render() {
  W = innerWidth < 760 ? 340 : 520;
  if (!current()) ui.resort = followed[0]?.resort.id ?? null;
  const m = MODELS.find((x) => x.id === ui.model) ?? MODELS[0];
  ui.model = m.id;
  $('#model').value = m.id;
  $('#long').checked = ui.long;
  $('#model-note').textContent = `${m.org}. ${m.note}`;
  $('#bands').replaceChildren(...['base', 'media', 'cima'].map((b) => el('button', { type: 'button', 'aria-pressed': String(ui.band === b), onclick: () => set({ band: b }) }, cap(b))));
  renderRadar();
  renderDetail();
}

function renderRadar() {
  const box = $('#radar');
  if (!followed.length) {
    box.replaceChildren(el('div', { class: 'panel' }, el('h2', {}, 'Aún no sigues ninguna estación'), el('p', { class: 'muted' }, 'Añade una o varias y empezaremos a guardar su previsión cada 6 horas.')));
    return;
  }
  const dates = [...new Set(followed.flatMap((f) => (f.report ? Object.keys(f.report.models).flatMap((m) => daysOf(f, m, 'media').map((d) => d.date)) : [])))].sort();
  const row = (f) => {
    const days = daysOf(f);
    return el('tr', { 'aria-current': f.resort.id === ui.resort && 'true' },
      el('th', { scope: 'row' }, el('button', { type: 'button', onclick: () => set({ resort: f.resort.id }) }, f.resort.name)),
      dates.map((date) => {
        const d = days.find((x) => x.date === date);
        if (!d) return el('td', {}, el('span', { class: 'none', title: 'Sin datos de este modelo' }, '–'));
        const t = tier(date);
        const mark = t ? span(rangeOf(f, date, 'score')) : String(d.score);
        const tip = [[null, mark, t ? 'nota según el modelo' : 'nota'], [null, snow(d.piste).name, 'en pista'], [null, t ? span(rangeOf(f, date, 'snow'), ' cm') : `${num(d.snow)} cm`, 'nieve nueva']];
        return el('td', {}, el('button', {
          type: 'button', class: `cell ${t ? 'range' : q(d.score)}`, 'aria-pressed': String(f.resort.id === ui.resort && date === ui.date),
          'aria-label': `${f.resort.name}, ${longDay(date)}: ${t ? `${TIERS[t].name.toLowerCase()}, nota ${mark}` : `nota ${mark}, ${LEVELS[levelOf(d.score)][1]}`}`,
          onclick: () => set({ resort: f.resort.id, date }), ...hover(() => [shortDay(date), tip]),
        }, mark));
      }));
  };
  if (!dates.includes(ui.date)) ui.date = dates[0] ?? null;
  box.replaceChildren(el('div', { class: 'panel' },
    el('h3', {}, `Nota de esquí de los próximos ${dates.length} días, de 0 a 100`),
    el('div', { class: 'scroll' }, el('table', { class: 'radar' },
      el('thead', {}, el('tr', {}, el('th', {}, ''), TIERS.map((x, i) => [x.name, dates.filter((d) => tier(d) === i).length]).filter(([, n]) => n).map(([name, n]) => el('th', { class: 'tier', scope: 'colgroup', colspan: n }, name))),
        el('tr', {}, el('th', {}, ''), dates.map((d) => el('th', { scope: 'col' }, weekday(d), el('br'), dayNum(d))))),
      el('tbody', {}, followed.map(row)))),
    el('div', { class: 'legend' }, LEVELS.map(([min, name], i) => el('span', {}, el('i', { class: `q${4 - i}` }), `${name} (${i ? `${min}–${LEVELS[i - 1][0] - 1}` : `${min} o más`})`))),
    el('p', { class: 'muted' }, 'A partir del octavo día no hay detalle suficiente para dar una nota: se muestra la horquilla entre modelos.')));
}

function renderDetail() {
  const f = current(); const box = $('#detail');
  if (!f) { box.replaceChildren(); return; }
  const { resort, report } = f;
  const band = report?.bands.find((b) => b.id === ui.band);
  const head = el('div', { class: 'title' },
    el('div', {}, el('h2', {}, resort.name), el('div', { class: 'muted' }, `${resort.region}, de ${num(resort.base)} a ${num(resort.top)} m`, report && `. Actualizado el ${when(f.fetchedAt)}${f.live ? ', en directo desde tu navegador' : ''}`)),
    el('div', {},
      el('button', { type: 'button', class: 'ghost', onclick: () => act('Actualizando…', () => source.refresh(f.id)) }, 'Actualizar'),
      el('button', { type: 'button', class: 'ghost', onclick: () => confirm(`¿Dejar de seguir ${resort.name}?`) && act('', () => source.unfollow(f.id)) }, 'Dejar de seguir')));
  const error = f.error && el('p', { class: 'error' }, `La última descarga del servidor ha fallado: ${f.error}. ${f.live ? 'Tu navegador ha pedido los datos por su cuenta, pero esta consulta no queda guardada en el seguimiento.' : report ? 'Se muestran los últimos datos guardados.' : 'Se reintentará dentro de una hora.'}`);
  if (!report) { box.replaceChildren(head, error || el('p', { class: 'muted' }, f.pending ? 'En cola: su primera previsión se descargará en los próximos minutos.' : 'Aún no hay previsión para esta estación.')); return; }

  const days = daysOf(f);
  const day = days.find((d) => d.date === ui.date);
  const firm = days.filter((d) => tier(d.date) === 0);
  const best = firm.length && firm.reduce((a, b) => (b.score > a.score ? b : a));
  const summary = best && el('p', {}, `Mejor día de los próximos ${firm.length} según ${modelName(ui.model)}: `, el('strong', {}, longDay(best.date)), `, nota ${best.score} con nieve ${snow(best.piste).name.toLowerCase()}. En ese plazo caerían ${num(Math.round(firm.reduce((s, d) => s + d.snow, 0)))} cm a ${num(band.elevation)} m.${days.length < horizon() ? ` Este modelo solo llega a ${days.length} días.` : ''}`);
  box.replaceChildren(...[head, error, summary,
    el('div', { class: 'panel day' }, day ? (tier(day.date) ? trendPanel(day, f) : dayPanel(day, f)) : el('p', {}, `${modelName(ui.model)} no llega al ${ui.date ? longDay(ui.date) : 'día elegido'}.`), modelsPanel(f), day && el('div', { class: 'wide' }, partsPanel(day))),
    el('section', { class: 'grid2' },
      el('div', { class: 'panel' }, el('h3', {}, `Nieve nueva por día a ${num(band.elevation)} m (cm)`), snowChart(days), days.some((d) => tier(d.date)) && el('p', { class: 'muted' }, 'Más tenue: tendencia, a más de 7 días.')),
      el('div', { class: 'panel' }, el('h3', {}, 'Espesor estimado por altitud (cm)'), depthChart(f))),
    el('section', { class: 'panel' }, el('h3', {}, 'Día a día'), daysTable(days, f)),
    el('section', { class: 'grid2' }, evolutionPanel(f), obsPanel(f))].filter(Boolean));
}

function dayPanel(d, f) {
  const c = f.report.consensus[ui.band].find((x) => x.date === d.date);
  const P = snow(d.piste); const O = snow(d.off);
  const item = (t, v, s) => [el('dt', {}, t), el('dd', {}, v, s && el('small', {}, s))];
  const [icon, sky] = SKY[d.sky];
  const why = d.powder.why.length ? `: ${d.powder.why.join(' y ')}` : '';
  return el('div', {},
    el('div', { class: 'head' }, el('div', { class: `big ${q(d.score)}` }, String(d.score)),
      el('div', {}, el('h2', {}, cap(longDay(d.date))), el('div', {}, `Jornada ${LEVELS[levelOf(d.score)][1].toLowerCase()}`), el('div', { class: 'muted' }, `Fiabilidad ${c.confidence}`))),
    el('dl', {},
      item('En pista', P.name, d.reported ? `Según el parte de la estación. ${P.text}` : P.text),
      item('Fuera de pista', O.name, d.off === 'insuficiente' ? 'Menos de 30 cm de nieve natural.' : O.text),
      item('Nieve virgen', POWDER[d.powder.level], `Unos ${d.powder.cm} cm sin transformar${why}.`),
      item('Recién caída', `${d.fresh24} cm en 24 h`, `${d.fresh72} cm en 72 h, ya asentada, a las 10 h.`),
      item('Espesor', `${d.depth} cm`),
      item('Tiempo', `${icon} ${sky}`, `De ${d.tMin} a ${d.tMax} °C${d.rain >= 0.5 ? `, ${num(d.rain)} mm de lluvia` : ''}.`),
      item('Viento', `${d.wind} km/h`, `Rachas de ${d.gust} km/h${d.gustKnown ? '' : ' (estimadas)'}.`)),
    d.notes.length > 0 && el('ul', { class: 'notes' }, d.notes.map((n) => el('li', {}, n))));
}

function partsPanel(d) {
  if (!d.parts.length) return el('p', { class: 'muted' }, `El detalle de mañana, tarde y noche solo se da para los próximos ${PART_DAYS} días. Más allá los modelos no dan datos suficientes por horas.`);
  const icon = (p) => (p.name === 'Noche' && p.sky === 'sol' ? ['🌙', 'Despejado'] : SKY[p.sky]);
  const rows = [
    ['Tiempo', (p) => icon(p).join(' ')],
    ['Temperatura', (p) => `${p.tMin} / ${p.tMax} °C`],
    ['Sensación mínima', (p) => `${p.chill} °C`],
    ['Nieve', (p) => (p.snow ? `${num(p.snow)} cm` : '–')],
    ['Lluvia', (p) => (p.rain ? `${num(p.rain)} mm` : '–')],
    ['Cota de nieve aprox.', (p) => (p.snowLine == null ? '–' : `${num(p.snowLine)} m`)],
    ['Viento', (p) => `${p.wind} km/h`],
    ['Rachas', (p) => `${p.gustKnown ? '' : '≈ '}${p.gust} km/h`],
  ];
  return el('div', {}, el('h3', {}, 'Mañana, tarde y noche'), el('div', { class: 'scroll' }, el('table', { class: 'data parts' },
    el('thead', {}, el('tr', {}, el('td', {}), d.parts.map((p) => el('th', { scope: 'col' }, p.name)))),
    el('tbody', {}, rows.map(([name, f]) => el('tr', {}, el('th', { scope: 'row' }, name), d.parts.map((p) => el('td', {}, f(p)))))))),
    el('p', { class: 'muted' }, 'Mañana de 6 a 12 h, tarde de 12 a 18 h y noche hasta las 6 h del día siguiente.'));
}

/** Más allá de 7 días: solo horquillas y qué dicen los modelos, sin detalles que nadie puede saber. */
function trendPanel(d, f) {
  const t = tier(d.date);
  const all = MODELS.filter((m) => m.id !== 'best_match').map((m) => daysOf(f, m.id).find((x) => x.date === d.date)).filter(Boolean);
  const votes = Object.entries(all.reduce((v, x) => ({ ...v, [snow(x.piste).name]: (v[snow(x.piste).name] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const item = (k, v) => [el('dt', {}, k), el('dd', {}, v)];
  return el('div', {},
    el('div', { class: 'head' }, el('div', { class: 'big range' }, span(rangeOf(f, d.date, 'score'))),
      el('div', {}, el('h2', {}, cap(longDay(d.date))), el('div', {}, TIERS[t].name))),
    el('p', { class: 'muted' }, t === 1
      ? 'Sirve para saber si viene frío, calor o nieve, pero no para elegir el día.'
      : 'Solo llegan dos modelos independientes, ECMWF y GFS, y con poco detalle. No decidas nada con esto.'),
    el('dl', {},
      item('Nieve nueva', span(rangeOf(f, d.date, 'snow'), ' cm')),
      item('Espesor', span(rangeOf(f, d.date, 'depth'), ' cm')),
      item('Temperatura', `mínimas de ${span(rangeOf(f, d.date, 'tMin')).replace('–', ' a ')} °C, máximas de ${span(rangeOf(f, d.date, 'tMax')).replace('–', ' a ')} °C`),
      item('En pista', votes.map(([name, v]) => `${name} (${v} de ${all.length} modelos)`).join(', ') || 'Sin datos')));
}

function modelsPanel(f) {
  const rows = MODELS.map((m) => [m, daysOf(f, m.id).find((d) => d.date === ui.date)]);
  const c = f.report.consensus[ui.band].find((x) => x.date === ui.date);
  const range = ([a, b], u) => (a === b ? `${num(a)} ${u}` : `entre ${num(a)} y ${num(b)} ${u}`);
  return el('div', {}, el('h3', {}, 'Qué dice cada modelo ese día'),
    c?.snow && el('p', { class: 'muted' }, `Nieve nueva: ${range(c.snow, 'cm')}. Espesor: ${range(c.depth, 'cm')}.`),
    el('div', { class: 'scroll' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['Modelo', 'Nota', 'Nieve', 'Rachas', 'En pista'].map((h, i) => el('th', { class: i > 0 && i < 4 && 'n' }, h)))),
      el('tbody', {}, rows.map(([m, d]) => el('tr', { class: m.id === ui.model && 'sel', 'data-model': m.id, onclick: () => set({ model: m.id }) },
        el('td', {}, el('button', { type: 'button' }, m.name)),
        d ? [el('td', { class: 'n' }, String(d.score)), el('td', { class: 'n' }, `${num(d.snow)} cm`), el('td', { class: 'n' }, `${d.gust} km/h`), el('td', {}, snow(d.piste).name)]
          : el('td', { colspan: 4, class: 'muted' }, 'No llega a este día')))))));
}

function daysTable(days, f) {
  const con = f.report.consensus[ui.band];
  const heads = [['Día'], ['Nota', 1], ['Tiempo'], ['Temp.', 1], ['Rachas', 1], ['Nieve nueva', 1], ['Espesor', 1], ['En pista'], ['Fuera de pista'], ['Virgen'], ['Fiabilidad']];
  return el('div', { class: 'scroll' }, el('table', { class: 'data' },
    el('thead', {}, el('tr', {}, heads.map(([h, n]) => el('th', { class: n && 'n' }, h)))),
    el('tbody', {}, days.map((d) => { const t = tier(d.date); const r = (k, u = '') => (t ? span(rangeOf(f, d.date, k), u) : `${num(d[k])}${u}`); return el('tr', { 'data-date': d.date, class: [d.date === ui.date && 'sel', t && 'soft'].filter(Boolean).join(' ') || null, onclick: () => { set({ date: d.date }); $('.day').scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
      el('td', {}, el('button', { type: 'button' }, shortDay(d.date))),
      el('td', { class: 'n' }, r('score')), el('td', {}, SKY[d.sky].join(' ')), el('td', { class: 'n' }, `${d.tMin} / ${d.tMax} °C`),
      el('td', { class: 'n' }, t ? '–' : `${d.gustKnown ? '' : '≈ '}${d.gust} km/h`), el('td', { class: 'n' }, r('snow', ' cm')), el('td', { class: 'n' }, r('depth', ' cm')),
      el('td', {}, snow(d.piste).name), el('td', {}, t ? '–' : snow(d.off).name), el('td', {}, t ? '–' : POWDER[d.powder.level]),
      el('td', {}, cap(con.find((c) => c.date === d.date).confidence))); }))));
}

const compared = new Map(); // estación -> capturas ya calculadas
function evolutionPanel(f) {
  const title = el('h3', {}, 'Cómo ha ido cambiando la previsión');
  const runs = compared.get(f.id);
  if (!runs) {
    const button = el('button', { type: 'button', class: 'ghost', onclick: async () => {
      button.disabled = true;
      try { compared.set(f.id, await source.compare(f)); render(); } catch (e) { fail(e); button.disabled = false; }
    } }, 'Comparar con días anteriores');
    return el('div', { class: 'panel' }, title, el('p', { class: 'muted' }, 'Mira qué decían las previsiones de los últimos días para el día que tienes seleccionado.'), button);
  }
  const rows = runs.map((r) => [r.fetchedAt, r.report.models[ui.model]?.[ui.band].find((d) => d.date === ui.date)]).filter(([, d]) => d);
  return el('div', { class: 'panel' }, title,
    el('p', { class: 'muted' }, `Para el ${longDay(ui.date)}, según ${modelName(ui.model)}. ${rows.length < 2 ? 'Aún no hay con qué compararla.' : 'Se muestra la última captura de cada día.'}`),
    rows.length > 0 && el('div', { class: 'scroll' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['Captura', 'Nota', 'Nieve', 'Espesor', 'En pista'].map((h, i) => el('th', { class: i > 0 && i < 4 && 'n' }, h)))),
      el('tbody', {}, rows.map(([at, d]) => el('tr', {}, el('td', {}, when(at)), el('td', { class: 'n' }, String(d.score)), el('td', { class: 'n' }, `${num(d.snow)} cm`), el('td', { class: 'n' }, `${d.depth} cm`), el('td', {}, snow(d.piste).name)))))));
}

function obsPanel(f) {
  const today = todayLocal(); const id = f.id;
  const input = (name, label, p) => el('label', {}, label, el('input', { name, ...p }));
  const form = el('form', { class: 'obs', onsubmit: (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    act('Recalculando…', () => source.observe(id, { date: v.date, min: v.min === '' ? null : +v.min, max: v.max === '' ? null : +v.max, type: v.type || null }));
  } },
  input('date', 'Día', { type: 'date', required: true, max: today, value: today }),
  input('min', 'Mínimo (cm)', { type: 'number', min: 0, max: 1000, inputmode: 'numeric' }),
  input('max', 'Máximo (cm)', { type: 'number', min: 0, max: 1000, inputmode: 'numeric' }),
  el('label', {}, 'Nieve en pista', el('select', { name: 'type' }, el('option', { value: '' }, 'Sin indicar'), REPORT_TYPES.map((t) => el('option', { value: t }, snow(t).name)))),
  el('button', {}, 'Corregir'));
  const said = (o) => [o.min != null && `de ${num(o.min)} a ${num(o.max)} cm`, o.type && snow(o.type).name.toLowerCase()].filter(Boolean).join(', ');
  const was = (o) => { const c = f.report.checks[o.date]; return c && o.min != null ? `de ${num(c.base)} a ${num(c.cima)} cm` : '–'; };
  return el('div', { class: 'panel' }, el('h3', {}, 'Corregir con el parte de la estación'),
    el('p', { class: 'muted' }, 'Apunta los espesores, el estado de la nieve o las dos cosas. Los días siguientes se calculan a partir de ahí, hasta que nieve, llueva o funda.'), form,
    f.observations.length > 0 && el('div', { class: 'scroll' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, ['Día', 'Parte', 'Calculado antes', ''].map((h) => el('th', {}, h)))), el('tbody', {}, f.observations.slice(0, 7).map((o) => el('tr', {},
      el('td', {}, shortDay(o.date)), el('td', {}, said(o)), el('td', {}, was(o)),
      el('td', { class: 'n' }, el('button', { type: 'button', onclick: () => act('Recalculando…', () => source.unobserve(id, o.date)) }, 'Quitar'))))))));
}

// ---- Gráficas ----
function hover(content) {
  const show = (e) => {
    const [title, rows] = content(); const tip = $('#tip');
    tip.replaceChildren(el('div', { class: 'muted' }, title), ...rows.map(([color, v, label]) => el('div', {}, color && el('i', { style: `background:${color}` }), el('b', {}, String(v)), ` ${label}`)));
    tip.hidden = false;
    const r = e.currentTarget.getBoundingClientRect(); const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    const y = r.top - tip.offsetHeight - 8;
    tip.style.top = `${y > 8 ? y : r.top + 48}px`;
  };
  const hide = () => { $('#tip').hidden = true; };
  return { onpointerenter: show, onfocus: show, onpointerleave: hide, onblur: hide };
}
let W = 520; const H = 210; const L = 32; const B = 34; const T = 16;
function frame(dates, max, right, label) {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => max / s <= 4) ?? 1000;
  const top = Math.max(step, Math.ceil(max / step) * step);
  const bw = (W - L - right) / dates.length;
  const x = (i) => L + bw * (i + 0.5); const y = (v) => T + (H - T - B) * (1 - v / top);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': label });
  for (let v = 0; v <= top; v += step) svg.append(el('line', { x1: L, x2: W - right, y1: y(v), y2: y(v), stroke: v ? 'var(--grid)' : 'var(--axis)' }), el('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, num(v)));
  dates.forEach((d, i) => { if (i % (W < 400 ? 3 : 2) === 0) svg.append(el('text', { x: x(i), y: H - 18, 'text-anchor': 'middle' }, weekday(d)), el('text', { x: x(i), y: H - 4, 'text-anchor': 'middle' }, dayNum(d))); });
  return { svg, x, y, bw };
}
const hit = (g, i, tip, extra = {}) => el('rect', { x: g.x(i) - g.bw / 2, y: T, width: g.bw, height: H - T - B, fill: 'transparent', tabindex: 0, ...hover(tip), ...extra });

function snowChart(days) {
  if (!days.length) return el('p', { class: 'muted' }, 'Sin datos de este modelo.');
  const max = Math.max(...days.map((d) => d.snow));
  if (max < 0.5) return el('p', { class: 'muted' }, 'No se espera nieve nueva en estos días.');
  const g = frame(days.map((d) => d.date), max, 4, 'Nieve nueva por día');
  days.forEach((d, i) => {
    const w = Math.min(24, g.bw - 3); const x = g.x(i) - w / 2; const y = g.y(d.snow); const h = g.y(0) - y; const r = Math.min(4, h);
    if (h > 0.3) g.svg.append(el('path', { fill: 'var(--s1)', opacity: tier(d.date) ? 0.4 : null, d: `M${x} ${g.y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` }));
    if (d.snow === max) g.svg.append(el('text', { class: 'val', x: g.x(i), y: y - 5, 'text-anchor': 'middle' }, num(Math.round(d.snow))));
    g.svg.append(hit(g, i, () => [shortDay(d.date), [['var(--s1)', `${num(d.snow)} cm`, 'nieve nueva'], ...(tier(d.date) ? [[null, span(rangeOf(current(), d.date, 'snow'), ' cm'), 'según el modelo']] : [])]], { 'aria-label': `${longDay(d.date)}: ${num(d.snow)} cm` }));
  });
  return g.svg;
}

function depthChart(f) {
  const series = ['cima', 'media', 'base'].map((b) => ({ b, days: daysOf(f, ui.model, b), elev: f.report.bands.find((x) => x.id === b).elevation }));
  const dates = series[0].days.map((d) => d.date);
  if (!dates.length) return el('p', { class: 'muted' }, 'Sin datos de este modelo.');
  const g = frame(dates, Math.max(...series.flatMap((s) => s.days.map((d) => d.depth))), 40, 'Espesor por altitud');
  for (const s of series) {
    const last = s.days.length - 1;
    const line = (from, to, opacity) => to > from && el('path', { opacity, d: s.days.slice(from, to + 1).map((d, i) => `${i ? 'L' : 'M'}${g.x(from + i)} ${g.y(d.depth)}`).join(''), fill: 'none', stroke: BAND_COLORS[s.b], 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    const cut = Math.min(last, s.days.filter((d) => tier(d.date) === 0).length - 1);
    g.svg.append(...[line(0, cut), line(Math.max(0, cut), last, 0.4)].filter(Boolean), el('circle', { cx: g.x(last), cy: g.y(s.days[last].depth), r: 4, fill: BAND_COLORS[s.b], stroke: 'var(--surface)', 'stroke-width': 2 }));
  }
  dates.forEach((date, i) => {
    const rows = series.map((s) => [BAND_COLORS[s.b], `${s.days[i].depth} cm`, `${s.b}, ${num(s.elev)} m`]);
    const line = el('line', { x1: g.x(i), x2: g.x(i), y1: T, y2: H - B, stroke: 'var(--axis)', visibility: 'hidden' });
    const h = hit(g, i, () => [shortDay(date), rows], { 'aria-label': `${longDay(date)}: ${rows.map((r) => `${r[2]}, ${r[1]}`).join('; ')}` });
    for (const e of ['pointerenter', 'focus']) h.addEventListener(e, () => line.setAttribute('visibility', 'visible'));
    for (const e of ['pointerleave', 'blur']) h.addEventListener(e, () => line.setAttribute('visibility', 'hidden'));
    g.svg.append(line, h);
  });
  return el('div', {}, g.svg, el('div', { class: 'legend' }, series.map((s) => el('span', {}, el('i', { class: 'line', style: `background:${BAND_COLORS[s.b]}` }), `${cap(s.b)}, ${num(s.elev)} m`))));
}

// ---- Arranque ----
function showLogin(on) {
  $('#login').hidden = !on; $('main').hidden = on; $('#add').hidden = on; $('#logout').hidden = on || source.demo;
  if (on) $('#login input').focus();
}
$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const error = $('#login-error'); error.textContent = '';
  try { await source.login(new FormData(e.target).get('password')); e.target.reset(); start(); } catch (err) { error.textContent = err.message; }
});
$('#logout').addEventListener('click', async () => { try { await source.logout(); followed = []; compared.clear(); showLogin(true); } catch (e) { fail(e); } });
$('#model').addEventListener('change', (e) => set({ model: e.target.value }));
$('#long').addEventListener('change', (e) => set({ long: e.target.checked }));
$('#add').addEventListener('click', () => {
  const free = RESORTS.filter((r) => !followed.some((f) => f.id === r.id));
  const group = (area) => {
    const list = free.filter((r) => r.area === area);
    const boxes = list.map((r) => el('input', { type: 'checkbox', value: r.id }));
    return list.length > 0 && el('fieldset', {}, el('legend', {}, area),
      list.length > 1 && el('button', { type: 'button', class: 'link', onclick: () => { const on = !boxes.every((b) => b.checked); boxes.forEach((b) => { b.checked = on; }); } }, 'Marcar todas'),
      list.map((r, i) => el('label', {}, boxes[i], el('span', {}, r.name, r.region !== area && el('span', { class: 'muted' }, ` ${r.region}`)))));
  };
  $('#options').replaceChildren(...(free.length ? AREAS.map(group).filter(Boolean) : [el('p', {}, 'Ya sigues todas las estaciones del catálogo.')]));
  $('#picker').returnValue = ''; $('#picker').showModal();
});
$('#picker').addEventListener('close', () => {
  const ids = [...document.querySelectorAll('#options input:checked')].map((i) => i.value);
  if ($('#picker').returnValue === 'ok' && ids.length) { ui.resort = ids[0]; act('Descargando previsiones…', () => source.follow(ids)); }
});

let retry;
async function load() {
  followed = await source.load();
  compared.clear();
  render();
  clearTimeout(retry);
  if (followed.some((f) => f.pending)) retry = setTimeout(refreshScreen, 2 * 60e3);
}
async function start() {
  $('#status').textContent = 'Cargando…';
  try { await load(); showLogin(false); $('#status').textContent = ''; } catch (e) { showLogin(false); fail(e); }
}
$('#demo').hidden = !source.demo;
$('#model').append(...MODELS.map((m) => el('option', { value: m.id }, m.name)));
start();
// Refresca la pantalla sin interrumpir a quien esté rellenando el parte
function refreshScreen() {
  if (!document.hidden && !$('main').hidden && !document.activeElement?.closest('form')) load().catch(() => {});
  else if (followed.some((f) => f.pending)) retry = setTimeout(refreshScreen, 2 * 60e3);
}
setInterval(refreshScreen, 30 * 60e3);
