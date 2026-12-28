import { resortById } from '../public/lib/resorts.js';
import { REPORT_TYPES, REPORT_DAYS } from '../public/lib/conditions.js';
import { openDb } from './db.js';
import { nextJob, runJob, justTried } from './jobs.js';
import { readList, listCookie, isVeteran } from './list.js';

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const json = (data, init) => Response.json(data, { ...init, headers: { 'cache-control': 'no-store', ...init?.headers } });
/** Devuelve texto JSON ya guardado, sin gastar CPU en interpretarlo. */
const raw = (body, headers) => {
  if (body == null) throw new HttpError(404, 'No encontrado');
  return new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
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
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  // Hasta mañana, por los husos horarios. Con un límite hacia atrás, nadie puede llenar la base de datos
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date)) || date > day(1) || date < day(-REPORT_DAYS)) throw new HttpError(400, `La fecha tiene que ser de los últimos ${REPORT_DAYS} días`);
  const hasDepth = min !== null || max !== null;
  if (hasDepth && (![min, max].every((x) => Number.isFinite(x) && x >= 0 && x <= 1000) || min > max)) throw new HttpError(400, 'Los espesores deben ir de 0 a 1000 cm, con el mínimo no mayor que el máximo');
  if (type !== null && !REPORT_TYPES.includes(type)) throw new HttpError(400, 'Estado de la nieve desconocido');
  if (!hasDepth && type === null) throw new HttpError(400, 'Indica los espesores o el estado de la nieve');
  return { date, min, max, type };
}

/** Todo lo que necesita el navegador al abrir, en texto JSON y en el orden de su lista. */
async function state(db, ids) {
  const { checks, captures, observations, bulletins } = await db.state(ids);
  if (checks.length < ids.length) await db.follow(ids); // la base de datos se ha creado de nuevo
  const items = ids.map((id) => {
    const own = (list) => list.filter((x) => x.resort === id);
    const f = own(checks)[0] ?? {};
    const item = JSON.stringify({
      id, historyAt: f.history_at,
      error: f.forecast_error ?? f.history_error,
      captures: own(captures).map((c) => ({ id: c.id, fetchedAt: c.fetched_at })),
      observations: own(observations).map(({ date, min, max, type }) => ({ date, min, max, type })),
      bulletinAt: f.bulletin_at, bulletinError: f.bulletin_error,
    });
    // Los partes ya son JSON: se insertan tal cual para no gastar CPU en interpretarlos
    return `${item.slice(0, -1)},"bulletins":[${own(bulletins).map((b) => b.body).join(',')}]}`;
  });
  return `[${items.join(',')}]`;
}

async function api(req, env, url) {
  const [, , root, id, sub, arg] = url.pathname.split('/');
  const route = `${req.method} ${root}${id ? '/:id' : ''}${sub ? `/${sub}` : ''}`;
  const db = await openDb(env.DB);
  const row = root === 'followed' && id ? await db.followedRow(id) : null;
  if (root === 'followed' && id && !row) throw new HttpError(404, 'Nadie sigue esa estación');
  switch (route) {
    case 'GET state': {
      const list = readList(req) ?? { ids: isVeteran(req) ? await db.oldList() : [], renew: true };
      const ids = list.ids.filter((x) => resortById(x));
      return raw(await state(db, ids), list.renew && ids.length && { 'set-cookie': listCookie(ids, url) });
    }
    case 'PUT followed': { // la lista entera de este dispositivo
      const { ids } = await readJson(req);
      if (!Array.isArray(ids) || !ids.every((x) => resortById(x))) throw new HttpError(400, 'Estación desconocida');
      const list = [...new Set(ids)];
      return json({ missing: await db.follow(list) }, { headers: { 'set-cookie': listCookie(list, url) } });
    }
    // Una captura nunca cambia: el navegador puede guardarla
    case 'GET captures/:id': return raw(await db.captureBody(Number(id) || 0), { 'cache-control': 'private, max-age=1209600, immutable' });
    // La dirección incluye la fecha del historial, así que también se puede guardar un día
    case 'GET history/:id': return raw(await db.historyBody(id), { 'cache-control': 'private, max-age=86400' });
    case 'POST followed/:id/refresh': {
      const { kind } = await readJson(req);
      if (!['forecast', 'history', 'bulletin'].includes(kind)) throw new HttpError(400, 'Tipo de descarga desconocido');
      if (kind === 'bulletin' && !resortById(id).bulletin) throw new HttpError(400, 'Esta estación no tiene parte automático');
      // Si se acaba de intentar, vale aquel resultado
      return json({ error: justTried(row, kind) ? row[`${kind}_error`] : await runJob(db, { resort: id, kind }, env) });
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
