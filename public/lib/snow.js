// Modelo de manto de nieve hora a hora. Es una simplificación tipo "índice de temperatura":
// nevada con densidad variable, asentamiento, fusión por temperatura y sol, lluvia y rehielo.
// Unidades: agua en mm (= kg/m²), espesores en cm, densidad en kg/m³, viento en km/h.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Temperatura de bulbo húmedo (Stull, 2011): decide mejor que el aire si cae nieve o lluvia. */
export function wetBulb(T, RH) {
  const r = clamp(RH ?? 85, 5, 99);
  return T * Math.atan(0.151977 * Math.sqrt(r + 8.313659)) + Math.atan(T + r) - Math.atan(r - 1.676331)
    + 0.00391838 * r ** 1.5 * Math.atan(0.023101 * r) - 4.686035;
}
/** Altitud aproximada a partir de la cual cuaja: donde la mitad de la precipitación cae en forma de nieve. */
export const snowLine = (elevation, T, RH) => Math.max(0, elevation + (wetBulb(T, RH) - 0.9) / 0.0055);
/** Sensación térmica (fórmula de Environment Canada, viento en km/h). */
export const windChill = (T, wind) => (T <= 10 && wind >= 4.8
  ? 13.12 + 0.6215 * T - 11.37 * wind ** 0.16 + 0.3965 * T * wind ** 0.16 : T);
export const snowFraction = (T, RH) => clamp(1 - wetBulb(T, RH) / 1.8, 0, 1);
/** Densidad de la nieve nueva (Hedstrom y Pomeroy, 1998). */
export const newSnowDensity = (T) => clamp(67.92 + 51.25 * Math.exp(Math.min(T, 1.5) / 2.59), 60, 180);

export function createPack(depthCm = 0) {
  return {
    layers: depthCm > 0 ? [{ ice: (depthCm / 100) * 300, rho: 300, age: 999 }] : [], // de abajo arriba
    liquid: 0, snowSinceWet: 0, hoursSinceWet: 999, hoursSinceSnow: 999, recentSnow: 0,
    reported: null, // último estado de pistas según el parte, y lo ocurrido desde entonces
  };
}
export const clonePack = (p) => ({ ...p, reported: p.reported && { ...p.reported }, layers: p.layers.map((l) => ({ ...l })) });

const cm = (l) => (l.ice / l.rho) * 100;
export const depthOf = (p, maxAge = Infinity) => p.layers.reduce((s, l) => (l.age <= maxAge ? s + cm(l) : s), 0);
const iceOf = (p) => p.layers.reduce((s, l) => s + l.ice, 0);

/** Ajusta el espesor simulado al observado en el parte, añadiendo o quitando nieve vieja del fondo. */
export function calibrate(p, observedCm) {
  let diff = observedCm - depthOf(p);
  if (diff > 0) {
    p.layers.unshift({ ice: (diff / 100) * 400, rho: 400, age: 999 }); // nieve pisada o producida
    return;
  }
  while (diff < -0.01 && p.layers.length) {
    const l = p.layers[0];
    const c = cm(l);
    if (c <= -diff) { p.layers.shift(); diff += c; } else { l.ice *= 1 + diff / c; diff = 0; }
  }
}

/** Avanza una hora y devuelve el registro de esa hora. */
export function step(p, h) {
  const T = h.T;
  const P = h.P ?? 0;
  const frac = P > 0 ? snowFraction(T, h.RH) : 0;
  const snowMm = P * frac;
  const rain = P - snowMm;

  for (const l of p.layers) {
    const wet = p.liquid > 0.02 * iceOf(p);
    const max = wet ? 480 : 340;
    if (l.rho < max) l.rho += (max - l.rho) * (wet ? 0.02 : T < -5 ? 0.004 : 0.006);
    l.age++;
  }

  let snowCm = 0;
  if (snowMm > 0) {
    const l = { ice: snowMm, rho: newSnowDensity(T), age: 0 };
    p.layers.push(l);
    snowCm = cm(l);
  }

  // Fusión: temperatura + radiación (Pellicciotti et al., 2005)
  let melt = 0;
  if (T > 1 && p.layers.length) {
    const albedo = p.hoursSinceSnow < 48 ? 0.8 : 0.65;
    let left = 0.05 * T + 0.0094 * (1 - albedo) * (h.SW ?? 0);
    while (left > 0 && p.layers.length) {
      const top = p.layers.at(-1);
      const m = Math.min(left, top.ice);
      top.ice -= m; left -= m; melt += m;
      if (top.ice < 1e-6) p.layers.pop();
    }
  }
  p.liquid += melt + rain;
  if (T < 0 && p.liquid > 0 && p.layers.length) {
    const f = Math.min(p.liquid, 0.15 * -T);
    p.liquid -= f;
    p.layers[0].ice += f;
  }
  p.liquid = Math.min(p.liquid, 0.06 * iceOf(p)); // el resto drena

  const wet = melt > 0.1 || rain > 0.2;
  p.snowSinceWet = wet ? 0 : p.snowSinceWet + snowCm;
  p.hoursSinceWet = wet ? 0 : p.hoursSinceWet + 1;
  p.recentSnow = p.recentSnow * 0.96 + snowCm;
  p.hoursSinceSnow = snowCm > 0 && p.recentSnow >= 3 ? 0 : p.hoursSinceSnow + 1;

  if (p.reported) {
    p.reported.hours++;
    p.reported.snow += snowCm;
    p.reported.wet ||= wet;
  }

  // Funde en una sola las capas de más de 4 días
  let n = 0;
  while (n < p.layers.length && p.layers[n].age > 96) n++;
  if (n > 1) {
    const old = p.layers.splice(0, n);
    const ice = old.reduce((s, l) => s + l.ice, 0);
    const vol = old.reduce((s, l) => s + l.ice / l.rho, 0);
    p.layers.unshift({ ice, rho: ice / vol, age: 999 });
  }

  return {
    time: h.time, T, P, chill: windChill(T, h.wind ?? 0), snowLine: P > 0.1 && h.elevation ? snowLine(h.elevation, T, h.RH) : null, rain, snowCm, melt, wet,
    known: h.known ?? true, sun: h.SW != null,
    // Si el modelo no da rachas se estiman, y se avisa: suelen ser 1,5 veces el viento medio
    wind: h.wind ?? 0, gust: h.gust ?? (h.wind ?? 0) * 1.5, gustKnown: h.gust != null, cloud: h.cloud, low: h.low,
    depth: depthOf(p), f24: depthOf(p, 24), f48: depthOf(p, 48), f72: depthOf(p, 72),
    snowSinceWet: p.snowSinceWet, hoursSinceWet: p.hoursSinceWet, hoursSinceSnow: p.hoursSinceSnow,
    reported: p.reported && { ...p.reported },
  };
}

/**
 * Simula una serie horaria. `observed` es {fecha: {depth, type}} y se aplica a las 10 h de ese día.
 * `onObserved(fecha, cm)` recibe lo que calculaba el modelo antes de corregirlo.
 * `windFactor` compensa que los modelos globales suavizan el viento en las cotas altas.
 */
export function simulate(pack, hours, { observed = {}, windFactor = 1, elevation = 0, onObserved } = {}) {
  return hours.map((h, i) => {
    const prev = hours[i - 1];
    const x = { ...h, T: h.T ?? prev?.T ?? 0, known: h.T != null && h.P != null, elevation };
    if (x.wind != null) x.wind *= windFactor;
    if (x.gust != null) x.gust *= windFactor;
    const [date, clock] = h.time.split('T');
    const seen = clock === '10:00' && observed[date];
    if (seen) {
      onObserved?.(date, Math.round(depthOf(pack)));
      if (seen.depth != null) calibrate(pack, seen.depth);
      if (seen.type) pack.reported = { type: seen.type, hours: -1, snow: 0, wet: false };
    }
    return step(pack, x);
  });
}
