// Coordenadas y cotas aproximadas. Para añadir una estación basta con otra línea.
export const RESORTS = [
  { id: 'san-isidro', name: 'San Isidro', region: 'León', lat: 43.06, lon: -5.38, base: 1500, top: 2100 },
  { id: 'fuentes-de-invierno', name: 'Fuentes de Invierno', region: 'Asturias', lat: 43.05, lon: -5.34, base: 1500, top: 1950 },
  { id: 'valgrande-pajares', name: 'Valgrande-Pajares', region: 'Asturias', lat: 42.98, lon: -5.77, base: 1350, top: 1830 },
  { id: 'leitariegos', name: 'Leitariegos', region: 'León', lat: 42.99, lon: -6.42, base: 1510, top: 1830 },
  { id: 'alto-campoo', name: 'Alto Campoo', region: 'Cantabria', lat: 43.03, lon: -4.37, base: 1650, top: 2125 },
  { id: 'formigal', name: 'Formigal', region: 'Huesca', lat: 42.78, lon: -0.38, base: 1500, top: 2250 },
  { id: 'candanchu', name: 'Candanchú', region: 'Huesca', lat: 42.78, lon: -0.53, base: 1530, top: 2400 },
  { id: 'astun', name: 'Astún', region: 'Huesca', lat: 42.8, lon: -0.5, base: 1700, top: 2300 },
  { id: 'cerler', name: 'Cerler', region: 'Huesca', lat: 42.57, lon: 0.54, base: 1500, top: 2630 },
  { id: 'baqueira-beret', name: 'Baqueira Beret', region: 'Lleida', lat: 42.7, lon: 0.95, base: 1500, top: 2610 },
  { id: 'la-molina', name: 'La Molina', region: 'Girona', lat: 42.34, lon: 1.94, base: 1700, top: 2445 },
  { id: 'grandvalira', name: 'Grandvalira', region: 'Andorra', lat: 42.55, lon: 1.68, base: 1710, top: 2640 },
  { id: 'sierra-nevada', name: 'Sierra Nevada', region: 'Granada', lat: 37.09, lon: -3.39, base: 2100, top: 3300 },
];
export const resortById = (id) => RESORTS.find((r) => r.id === id);
/** Fecha de hoy (AAAA-MM-DD) en las estaciones: todas comparten la hora peninsular. */
export const todayLocal = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now);
