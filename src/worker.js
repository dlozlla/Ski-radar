import { resortById, tooSoon } from '../public/lib/resorts.js';
import { REPORT_TYPES } from '../public/lib/conditions.js';
import { openDb } from './db.js';
import { nextJob, runJob } from './jobs.js';
import { isLoggedIn, login, sessionCookie } from './auth.js';

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const json = (data, init) => Response.json(data, { ...init, headers: { 'cache-control': 'no-store', ...init?.headers } });
/** Devuelve texto JSON ya guardado, sin gastar CPU en interpretarlo. */
const raw = (body, cache = 'no-store') => {
  if (body == null) throw new HttpError(404, 'No encontrado');
  return new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': cache } });
};

async function readJson(req) {
  // Exigir JSON impide que otra web envíe formularios en tu nombre
  if (!req.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(415, 'Se esperaba JSON');
  const text = await req.text();
  if (text.length > 1e4) throw new HttpError(413, 'Petición demasiado grande');
  try { return JSON.parse(text) ?? {}; } catch { throw new HttpError(400, 'JSON no válido'); }
}

/** Un parte puede traer espesores, estado de la nieve o las dos cosas. */
function parseObservation({ date, min = null, max = null, type = null }) {
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10); // margen por husos horarios
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date)) || date > tomorrow) throw new HttpError(400, 'La fecha no es válida o es futura');
  const hasDepth = min !== null || max !== null;
  if (hasDepth && (![min, max].every((x) => Number.isFinite(x) && x >= 0 && x <= 1000) || min > max)) throw new HttpError(400, 'Los espesores deben ir de 0 a 1000 cm, con el mínimo no mayor que el máximo');
  if (type !== null && !REPORT_TYPES.includes(type)) throw new HttpError(400, 'Estado de la nieve desconocido');
  if (!hasDepth && type === null) throw new HttpError(400, 'Indica los espesores o el estado de la nieve');
  return { date, min, max, type };
}

/** Todo lo que necesita el navegador al abrir, en texto JSON. */
async function state(db) {
  const [followed, captures, observations, bulletins] = await Promise.all([db.followed(), db.captures(), db.observations(), db.bulletins()]);
  const items = followed.filter((f) => resortById(f.resort)).map((f) => {
    const item = JSON.stringify({
      id: f.resort, since: f.since, historyAt: f.history_at,
      error: f.forecast_error ?? f.history_error,
      captures: captures.filter((c) => c.resort === f.resort).map((c) => ({ id: c.id, fetchedAt: c.fetched_at })),
      observations: observations.filter((o) => o.resort === f.resort).map(({ date, min, max, type }) => ({ date, min, max, type })),
      bulletinAt: f.bulletin_at, bulletinError: f.bulletin_error,
    });
    // Los partes ya son JSON: se insertan tal cual para no gastar CPU en interpretarlos
    return `${item.slice(0, -1)},"bulletins":[${bulletins.filter((b) => b.resort === f.resort).map((b) => b.body).join(',')}]}`;
  });
  return `[${items.join(',')}]`;
}

async function api(req, env, url) {
  const [, , root, id, sub, arg] = url.pathname.split('/');
  const route = `${req.method} ${root}${id ? '/:id' : ''}${sub ? `/${sub}` : ''}`;
  if (!env.APP_PASSWORD) throw new HttpError(503, 'Falta configurar el secreto APP_PASSWORD en Cloudflare');

  if (route === 'POST login') {
    const ip = req.headers.get('cf-connecting-ip') ?? 'local';
    if (env.LOGIN_LIMIT && !(await env.LOGIN_LIMIT.limit({ key: ip })).success) throw new HttpError(429, 'Demasiados intentos. Espera un minuto');
    const token = await login((await readJson(req)).password, env.APP_PASSWORD);
    if (!token) throw new HttpError(401, 'Contraseña incorrecta');
    return json({ ok: true }, { headers: { 'set-cookie': sessionCookie(token, url) } });
  }
  if (route === 'POST logout') return json({ ok: true }, { headers: { 'set-cookie': sessionCookie('', url) } });
  if (!(await isLoggedIn(req, env.APP_PASSWORD))) throw new HttpError(401, 'Inicia sesión');

  const db = await openDb(env.DB);
  const row = root === 'followed' && id ? await db.followedRow(id) : null;
  if (root === 'followed' && id && !row) throw new HttpError(404, 'No sigues esa estación');
  switch (route) {
    case 'GET state': return raw(await state(db));
    // Una captura nunca cambia: el navegador puede guardarla
    case 'GET captures/:id': return raw(await db.captureBody(Number(id) || 0), 'private, max-age=1209600, immutable');
    // La dirección incluye la fecha del historial, así que también se puede guardar un día
    case 'GET history/:id': return raw(await db.historyBody(id), 'private, max-age=86400');
    case 'POST followed': {
      const { ids } = await readJson(req);
      if (!Array.isArray(ids) || !ids.length || ids.length > 50 || !ids.every((x) => resortById(x))) throw new HttpError(400, 'Estación desconocida');
      await db.follow(ids);
      return json({ ok: true });
    }
    case 'DELETE followed/:id': await db.unfollow(id); return json({ ok: true });
    case 'POST followed/:id/refresh': {
      const { kind } = await readJson(req);
      if (!['forecast', 'history', 'bulletin'].includes(kind)) throw new HttpError(400, 'Tipo de descarga desconocido');
      if (kind === 'bulletin') {
        const resort = resortById(id);
        if (!resort.bulletin) throw new HttpError(400, 'Esta estación no tiene parte automático');
        if (tooSoon(resort, row.bulletin_at)) return json({ error: null }); // el guardado sigue valiendo
      }
      return json({ error: await runJob(db, { resort: id, kind }, env) });
    }
    case 'POST followed/:id/observations': await db.observe(id, parseObservation(await readJson(req))); return json({ ok: true });
    case 'DELETE followed/:id/observations': await db.unobserve(id, arg ?? ''); return json({ ok: true });
    default: throw new HttpError(404, 'No encontrado');
  }
}

export default {
  /** Se ejecuta con cada petición que no corresponde a un archivo de public/. */
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (!url.pathname.startsWith('/api/')) throw new HttpError(404, 'No encontrado');
      return await api(req, env, url);
    } catch (e) {
      if (!e.status) console.error(e);
      return json({ error: e.status ? e.message : 'Error interno' }, { status: e.status ?? 500 });
    }
  },
  /** Se ejecuta según "triggers.crons" de wrangler.jsonc. */
  async scheduled(_event, env) {
    const db = await openDb(env.DB);
    const job = nextJob(await db.followed());
    if (job) await runJob(db, job, env);
  },
};
