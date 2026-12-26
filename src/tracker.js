import { buildReport } from './report.js';

const REFRESH_MS = 6 * 3600e3; // los modelos globales se actualizan cada 6 h
const CHECK_MS = 15 * 60e3;

export function createTracker({ db, resorts, fetchWeather }) {
  const errors = new Map();
  const running = new Map();

  async function run(id) {
    try {
      const resort = resorts.get(id);
      const weather = await fetchWeather(resort);
      db.save(id, buildReport(resort, weather, db.observations(id)));
      errors.delete(id);
    } catch (e) {
      const reason = e.cause?.code ?? e.cause?.message;
      errors.set(id, reason ? `${e.message} (${reason})` : e.message);
      console.error(`[${id}] no se pudo actualizar:`, errors.get(id));
    }
  }
  /** Las peticiones de una misma estación se encadenan para que la última use siempre los datos más recientes. */
  function refresh(id) {
    const p = (running.get(id) ?? Promise.resolve()).then(() => run(id));
    running.set(id, p);
    return p.finally(() => { if (running.get(id) === p) running.delete(id); });
  }
  async function refreshStale() {
    for (const { resort } of db.followed()) {
      const last = db.lastFetch(resort);
      if (!running.has(resort) && (!last || Date.now() - Date.parse(last) >= REFRESH_MS)) await refresh(resort);
    }
  }
  return {
    refresh, refreshStale,
    error: (id) => errors.get(id) ?? null,
    start() { refreshStale(); return setInterval(refreshStale, CHECK_MS); },
  };
}
