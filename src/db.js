import { DatabaseSync } from 'node:sqlite';

const KEEP_DAYS = 45;

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS followed (resort TEXT PRIMARY KEY, since TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY, resort TEXT NOT NULL, fetched_at TEXT NOT NULL, report TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS snap_idx ON snapshots (resort, fetched_at);
    CREATE TABLE IF NOT EXISTS observations (
      resort TEXT NOT NULL, date TEXT NOT NULL, min REAL NOT NULL, max REAL NOT NULL, PRIMARY KEY (resort, date));
  `);
  const parse = (r) => r && { fetchedAt: r.fetched_at, ...JSON.parse(r.report) };
  return {
    /** Solo la primera vez que se crea la base de datos. */
    seed(resort) {
      if (db.prepare('PRAGMA user_version').get().user_version > 0) return;
      this.follow(resort);
      db.exec('PRAGMA user_version = 1');
    },
    followed: () => db.prepare('SELECT resort, since FROM followed ORDER BY since, rowid').all(),
    follow: (id) => db.prepare('INSERT OR IGNORE INTO followed VALUES (?, ?)').run(id, new Date().toISOString()),
    // Se conserva el historial por si se vuelve a seguir
    unfollow: (id) => db.prepare('DELETE FROM followed WHERE resort = ?').run(id),
    latest: (id) => parse(db.prepare('SELECT * FROM snapshots WHERE resort = ? ORDER BY fetched_at DESC LIMIT 1').get(id)),
    lastFetch: (id) => db.prepare('SELECT max(fetched_at) t FROM snapshots WHERE resort = ?').get(id).t,
    history: (id, limit) => db.prepare('SELECT * FROM snapshots WHERE resort = ? ORDER BY fetched_at DESC LIMIT ?').all(id, limit).map(parse),
    save(id, report, at = new Date()) {
      db.prepare('INSERT INTO snapshots (resort, fetched_at, report) VALUES (?, ?, ?)').run(id, at.toISOString(), JSON.stringify(report));
      db.prepare('DELETE FROM snapshots WHERE fetched_at < ?').run(new Date(Date.now() - KEEP_DAYS * 864e5).toISOString());
    },
    observations: (id) => db.prepare('SELECT date, min, max FROM observations WHERE resort = ? ORDER BY date DESC').all(id),
    observe: (id, o) => db.prepare('INSERT OR REPLACE INTO observations VALUES (?, ?, ?, ?)').run(id, o.date, o.min, o.max),
    unobserve: (id, date) => db.prepare('DELETE FROM observations WHERE resort = ? AND date = ?').run(id, date),
    close: () => db.close(),
  };
}
