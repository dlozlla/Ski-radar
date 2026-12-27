// Acceso a D1, la base de datos SQLite de Cloudflare.
const KEEP_DAYS = 8;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS followed (
    resort TEXT PRIMARY KEY, since TEXT NOT NULL,
    forecast_at TEXT, forecast_tried_at TEXT, forecast_error TEXT,
    history_at TEXT, history_tried_at TEXT, history_error TEXT)`,
  // Respuestas de Open-Meteo sin interpretar
  'CREATE TABLE IF NOT EXISTS history (resort TEXT PRIMARY KEY, body TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS captures (id INTEGER PRIMARY KEY, resort TEXT NOT NULL, fetched_at TEXT NOT NULL, body TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS captures_idx ON captures (resort, fetched_at)',
  'CREATE TABLE IF NOT EXISTS observations (resort TEXT, date TEXT, min REAL, max REAL, type TEXT, PRIMARY KEY (resort, date))',
  'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY)',
  // Solo la primera vez: empieza siguiendo San Isidro
  `INSERT INTO followed (resort, since) SELECT 'san-isidro', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE NOT EXISTS (SELECT 1 FROM meta WHERE key = 'seeded')`,
  "INSERT OR IGNORE INTO meta VALUES ('seeded')",
];

const ready = new WeakMap(); // las tablas se crean una vez por instancia del Worker
export async function openDb(d1) {
  if (!ready.has(d1)) ready.set(d1, d1.batch(SCHEMA.map((s) => d1.prepare(s))));
  try { await ready.get(d1); } catch (e) { ready.delete(d1); throw e; }
  const q = (sql, ...args) => d1.prepare(sql).bind(...args);
  const rows = async (stmt) => (await stmt.all()).results;
  return {
    followed: () => rows(q('SELECT * FROM followed ORDER BY since, rowid')),
    isFollowed: async (id) => !!(await q('SELECT 1 FROM followed WHERE resort = ?', id).first()),
    follow: (ids) => d1.batch(ids.map((id) => q('INSERT OR IGNORE INTO followed (resort, since) VALUES (?, ?)', id, new Date().toISOString()))),
    // Conserva las capturas por si se vuelve a seguir
    unfollow: (id) => q('DELETE FROM followed WHERE resort = ?', id).run(),
    captures: () => rows(q('SELECT id, resort, fetched_at FROM captures ORDER BY fetched_at DESC')),
    observations: () => rows(q('SELECT * FROM observations ORDER BY date DESC')),
    observe: (id, o) => q('INSERT OR REPLACE INTO observations (resort, date, min, max, type) VALUES (?, ?, ?, ?, ?)', id, o.date, o.min, o.max, o.type).run(),
    unobserve: (id, date) => q('DELETE FROM observations WHERE resort = ? AND date = ?', id, date).run(),
    captureBody: (id) => q('SELECT body FROM captures WHERE id = ?', id).first('body'),
    historyBody: (resort) => q('SELECT body FROM history WHERE resort = ?', resort).first('body'),
    // `kind` solo vale "forecast" o "history": nunca llega aquí texto del usuario
    saveWeather: (resort, kind, at, body, before = (h) => new Date(Date.parse(at) - h * 3600e3).toISOString()) => d1.batch([
      kind === 'history'
        ? q('INSERT OR REPLACE INTO history VALUES (?, ?)', resort, body)
        : q('INSERT INTO captures (resort, fetched_at, body) VALUES (?, ?, ?)', resort, at, body),
      // Guarda todas las de las últimas 36 h y, de antes, solo la última de cada día (hora de invierno)
      q('DELETE FROM captures WHERE resort = ? AND fetched_at < ?', resort, before(KEEP_DAYS * 24)),
      q(`DELETE FROM captures WHERE resort = ?1 AND fetched_at < ?2 AND id NOT IN (
        SELECT id FROM (SELECT id, max(fetched_at) FROM captures WHERE resort = ?1 GROUP BY date(fetched_at, '+1 hour')))`, resort, before(36)),
      q(`UPDATE followed SET ${kind}_at = ?, ${kind}_tried_at = ?, ${kind}_error = NULL WHERE resort = ?`, at, at, resort),
    ]),
    saveError: (resort, kind, at, msg) => q(`UPDATE followed SET ${kind}_tried_at = ?, ${kind}_error = ? WHERE resort = ?`, at, msg, resort).run(),
  };
}
