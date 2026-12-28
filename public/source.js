// De dónde salen los datos: del Worker (normal) o inventados en el navegador (?demo).
import { buildReport, mergeBulletins } from './lib/report.js';
import { weatherUrl, toWeather, historyEnd } from './lib/openmeteo.js';
import { resortById, todayLocal } from './lib/resorts.js';
import { demoWeather, demoBulletins } from './lib/demo.js';

const FRESH_MS = 7 * 3600e3;
const MAX_COMPARE = 7;
const BURST = 5; // previsiones que se piden de golpe; el resto espera al reloj para no agotar el cupo por minuto

const yesterdayOf = (day) => new Date(Date.parse(`${day}T12:00Z`) - 864e5).toISOString().slice(0, 10);
/** Calcula el informe con los partes. `past` es para una captura antigua: los posteriores no deben influir en lo que decía entonces. */
const report = (resort, weather, f, past = false) => buildReport(resort, weather, mergeBulletins(f.bulletins, f.observations).filter((o) => !past || o.date <= weather.today));
/** La captura más reciente de cada día. */
function onePerDay(captures) {
  const seen = new Set();
  return captures.filter((c) => { const d = todayLocal(new Date(c.fetchedAt)); return !seen.has(d) && seen.add(d); }).slice(0, MAX_COMPARE);
}

async function getJson(url, options) {
  const r = await fetch(url, options).catch(() => { throw new Error('no hay conexión'); });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data) throw new Error(data?.error ?? data?.reason ?? `el servidor respondió ${r.status}`);
  return data;
}

export const remote = {
  demo: false,
  call: (path, method = 'GET', body) => getJson(`/api/${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }),

  async load() {
    const list = await this.call('state');
    let direct = BURST;
    return Promise.all(list.map(async (f) => {
      const resort = resortById(f.id);
      const out = { ...f, resort, report: null, live: false, pending: false };
      const stale = !f.captures[0] || Date.now() - Date.parse(f.captures[0].fetchedAt) > FRESH_MS;
      const mayAsk = !stale || direct-- > 0;
      if (!f.captures[0] && !mayAsk) return { ...out, pending: true };
      try { Object.assign(out, await this.current(resort, f, stale && mayAsk)); } catch (e) { out.error ??= e.message; }
      return out;
    }));
  },
  /** Usa la última captura. Si falta o es vieja (`ask`), pregunta a Open-Meteo directamente desde el navegador. */
  async current(resort, f, ask) {
    const direct = (kind) => getJson(weatherUrl(resort, kind));
    const latest = f.captures[0];
    let forecast; let fetchedAt; let live = false;
    if (ask) {
      try { forecast = await direct('forecast'); fetchedAt = new Date().toISOString(); live = true; } catch (e) { if (!latest) throw e; }
    }
    if (!forecast) { forecast = await this.call(`captures/${latest.id}`); fetchedAt = latest.fetchedAt; }

    const today = forecast[0].hourly.time[0].slice(0, 10);
    let history = f.historyAt && await this.call(`history/${f.id}?v=${encodeURIComponent(f.historyAt)}`);
    if (!history || historyEnd(history) < yesterdayOf(today)) {
      try { history = await direct('history'); } catch (e) { if (!history) throw e; }
    }
    return { report: report(resort, toWeather(history, forecast), f), history, fetchedAt, live };
  },
  async compare(f) {
    return Promise.all(onePerDay(f.captures).map(async (c) => ({
      fetchedAt: c.fetchedAt, report: report(f.resort, toWeather(f.history, await this.call(`captures/${c.id}`)), f, true),
    })));
  },

  /** Cambia la lista de este dispositivo y pide ya lo que el servidor no tenía, porque nadie más lo sigue. */
  async choose(ids) {
    if (navigator.cookieEnabled === false) throw new Error('tu lista se guarda en una cookie y este navegador las tiene bloqueadas');
    const { missing } = await this.call('followed', 'PUT', { ids });
    // Los partes son pequeños y se piden todos; el que comparten dos estaciones, una sola vez
    const bulletins = new Map(missing.filter((id) => resortById(id).bulletin).map((id) => [resortById(id).bulletin.url, id]));
    // La lista ya está guardada: si algo de esto falla, lo dirá la propia estación al cargarse
    await Promise.allSettled([
      ...missing.slice(0, BURST).map((id) => this.refresh(id, ['history', 'forecast'])),
      ...[...bulletins.values()].map((id) => this.refresh(id, ['bulletin']))]);
  },
  refresh(id, kinds = ['history', 'forecast', ...(resortById(id)?.bulletin ? ['bulletin'] : [])]) {
    return Promise.all(kinds.map((kind) => this.call(`followed/${id}/refresh`, 'POST', { kind })));
  },
  observe(id, o) { return this.call(`followed/${id}/observations`, 'POST', o); },
  unobserve(id, date) { return this.call(`followed/${id}/observations/${date}`, 'DELETE'); },
};

let demoList = [{ id: 'san-isidro', observations: [], bulletins: demoBulletins() }];
const demoItem = (id) => demoList.find((f) => f.id === id);
export const demo = {
  demo: true,
  async load() {
    return demoList.map((f) => {
      const resort = resortById(f.id);
      return { ...f, resort, error: null, live: false, fetchedAt: new Date().toISOString(), report: report(resort, demoWeather(resort), f) };
    });
  },
  async compare(f) {
    return [0, 1, 2, 3, 4].map((n) => ({ fetchedAt: new Date(Date.now() - n * 864e5).toISOString(), report: report(f.resort, demoWeather(f.resort, n), f, true) }));
  },
  async choose(ids) { demoList = ids.map((id) => demoItem(id) ?? { id, observations: [], bulletins: resortById(id).bulletin ? demoBulletins() : [] }); },
  async refresh() {},
  async observe(id, o) { const f = demoItem(id); f.observations = [o, ...f.observations.filter((x) => x.date !== o.date)]; },
  async unobserve(id, date) { const f = demoItem(id); f.observations = f.observations.filter((x) => x.date !== date); },
};
