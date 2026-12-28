// La lista de estaciones de cada dispositivo. Va en una cookie: el servidor la lee, pero ni la guarda ni sabe de quién es.
// La pone el servidor, y no la página, porque Safari borra lo que guarda una página si pasan 7 días sin usarla.
const NAME = 'resorts';
const DAYS = 400; // los navegadores no admiten más
const RENEW = 30; // cada cuántos días se alarga; no en cada visita, para que una respuesta lenta no pise un cambio recién hecho
const today = () => Math.floor(Date.now() / 864e5);

const cookie = (req, name) => req.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

/** Las estaciones de este dispositivo y si toca alargar la cookie, o null si aún no ha elegido. */
export function readList(req) {
  const value = cookie(req, NAME); // el día en que se puso y los identificadores: «20815.san-isidro.formigal»
  if (value == null) return null;
  const [day, ...ids] = value.split('.');
  return { ids, renew: today() - day > RENEW };
}
export function listCookie(ids, url) {
  const secure = url.protocol === 'https:' ? '; Secure' : ''; // en local se usa http
  return `${NAME}=${[today(), ...ids].join('.')}; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=${DAYS * 86400}${secure}`;
}
/** Si este dispositivo ya entraba cuando la app tenía contraseña. Esa cookie duraba 180 días: desde julio de 2027 sobran esto y old_list. */
export const isVeteran = (req) => !!cookie(req, 'ski_session');
