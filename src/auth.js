// Acceso con una única contraseña, guardada en Cloudflare como secreto APP_PASSWORD.
// La cookie contiene un código derivado de ella: al cambiar la contraseña se cierran todas las sesiones.
const COOKIE = 'ski_session';
const DAYS = 180;

async function sessionToken(password) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode('ski-radar-session-v1'));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Compara sin revelar por el tiempo de respuesta cuántos caracteres coinciden. */
function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isLoggedIn(req, password) {
  const cookie = req.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  return !!cookie && same(cookie.slice(COOKIE.length + 1), await sessionToken(password));
}
export async function login(given, password) {
  if (typeof given !== 'string' || !given || given.length > 500) return null;
  const token = await sessionToken(password);
  return same(await sessionToken(given), token) ? token : null;
}
export function sessionCookie(token, url) {
  const secure = url.protocol === 'https:' ? '; Secure' : ''; // en local se usa http
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? DAYS * 86400 : 0}${secure}`;
}
