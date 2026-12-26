import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { MODELS } from './models.js';
import { SNOW_TYPES, POWDER } from './conditions.js';

const STATIC = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
const PUBLIC = new URL('../public/', import.meta.url);
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function readJson(req) {
  // Exigir JSON impide que otra web envíe formularios a este servidor
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Se esperaba JSON');
  let body = '';
  for await (const c of req) { body += c; if (body.length > 1e4) throw new HttpError(413, 'Petición demasiado grande'); }
  try { return JSON.parse(body) ?? {}; } catch { throw new HttpError(400, 'JSON no válido'); }
}

function parseObservation(b, today) {
  const { date, min, max } = b;
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date)) || date > today) throw new HttpError(400, 'La fecha no es válida o es futura');
  if (![min, max].every((x) => Number.isFinite(x) && x >= 0 && x <= 1000) || min > max) throw new HttpError(400, 'Los espesores deben ir de 0 a 1000 cm, con el mínimo no mayor que el máximo');
  return { date, min, max };
}

export function createApp({ db, tracker, resorts, demo = false }) {
  const view = (f) => ({
    resort: resorts.get(f.resort), since: f.since, error: tracker.error(f.resort),
    report: db.latest(f.resort) ?? null, observations: db.observations(f.resort),
  });
  const list = () => db.followed().filter((f) => resorts.has(f.resort)).map(view);

  async function api(req, url) {
    const [, , root, id, sub, arg] = url.pathname.split('/');
    const route = `${req.method} ${root}${id ? '/:id' : ''}${sub ? `/${sub}` : ''}`;
    if (id && !db.followed().some((f) => f.resort === id)) throw new HttpError(404, 'No sigues esa estación');
    switch (route) {
      case 'GET catalog': return { resorts: [...resorts.values()], models: MODELS, snowTypes: SNOW_TYPES, powder: POWDER, demo };
      case 'GET followed': return list();
      case 'POST followed': {
        const { ids } = await readJson(req);
        if (!Array.isArray(ids) || !ids.length || !ids.every((x) => resorts.has(x))) throw new HttpError(400, 'Estación desconocida');
        ids.forEach((x) => db.follow(x));
        await Promise.all(ids.map((x) => tracker.refresh(x)));
        return list();
      }
      case 'DELETE followed/:id': db.unfollow(id); return list();
      case 'POST followed/:id/refresh': await readJson(req); await tracker.refresh(id); return list();
      case 'POST followed/:id/observations': {
        const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
        db.observe(id, parseObservation(await readJson(req), db.latest(id)?.today ?? tomorrow));
        await tracker.refresh(id);
        return list();
      }
      case 'DELETE followed/:id/observations': db.unobserve(id, arg); await tracker.refresh(id); return list();
      case 'GET followed/:id/evolution': {
        const q = url.searchParams;
        return db.history(id, 60).flatMap((s) => {
          const d = s.models[q.get('model')]?.[q.get('band')]?.find((x) => x.date === q.get('date'));
          return d ? [{ fetchedAt: s.fetchedAt, snow: d.snow, depth: d.depth, piste: d.piste, score: d.score }] : [];
        });
      }
      default: throw new HttpError(404, 'No encontrado');
    }
  }

  return createServer(async (req, res) => {
    const send = (status, type, body) => {
      res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" });
      res.end(body);
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return send(200, 'application/json', JSON.stringify(await api(req, url)));
      const file = STATIC[url.pathname];
      if (!file) throw new HttpError(404, 'No encontrado');
      send(200, file[1], await readFile(new URL(file[0], PUBLIC)));
    } catch (e) {
      if (!e.status) console.error(e);
      send(e.status ?? 500, 'application/json', JSON.stringify({ error: e.status ? e.message : 'Error interno' }));
    }
  });
}
