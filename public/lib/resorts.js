// Coordenadas y cotas aproximadas. Para añadir una estación basta con otra línea.
// Solo se descargan datos de las que alguien ha elegido: el catálogo puede crecer sin coste.
// El parte se lee de LiftRadar (`liftradar` es su archivo allí y `joint`, qué estaciones comparten parte)
// o de la fuente que diga `bulletin`. Los lectores están en src/bulletins.js.
// `depthAt` es una página donde mirar el espesor cuando el parte no lo trae: es solo un enlace, porque no permite leerla sola.
const CATALOG = {
  'Cordillera Cantábrica y Galicia': [
    // LiftRadar también tiene San Isidro ('es/san-isidro'), pero sin espesor ni tipo de nieve
    { id: 'san-isidro', name: 'San Isidro', region: 'León', lat: 43.06, lon: -5.38, base: 1500, top: 2100, bulletin: { name: 'San-Isidro.NET', url: 'https://www.san-isidro.net/actual/estado', pause: 600e3 } },
    { id: 'fuentes-de-invierno', name: 'Fuentes de Invierno', region: 'Asturias', lat: 43.06, lon: -5.40, base: 1500, top: 1950, liftradar: 'es/fuentes-de-invierno' },
    { id: 'valgrande-pajares', name: 'Valgrande-Pajares', region: 'Asturias', lat: 42.98, lon: -5.77, base: 1350, top: 1830, liftradar: 'es/valgrande-pajares' },
    { id: 'leitariegos', name: 'Leitariegos', region: 'León', lat: 42.99, lon: -6.42, base: 1510, top: 1830, liftradar: 'es/leitariegos' },
    { id: 'alto-campoo', name: 'Alto Campoo', region: 'Cantabria', lat: 43.03, lon: -4.37, base: 1650, top: 2125, liftradar: 'es/alto-campoo' },
    { id: 'manzaneda', name: 'Manzaneda', region: 'Ourense', lat: 42.25, lon: -7.30, base: 1500, top: 1760, liftradar: 'es/manzaneda' },
  ],
  'Pirineo aragonés': [
    { id: 'formigal', name: 'Formigal', region: 'Huesca', lat: 42.78, lon: -0.38, base: 1500, top: 2250, liftradar: 'es/formigal-panticosa', joint: 'Formigal y Panticosa' },
    { id: 'panticosa', name: 'Panticosa', region: 'Huesca', lat: 42.71, lon: -0.28, base: 1185, top: 2230, liftradar: 'es/formigal-panticosa', joint: 'Formigal y Panticosa' },
    { id: 'candanchu', name: 'Candanchú', region: 'Huesca', lat: 42.78, lon: -0.53, base: 1530, top: 2400, liftradar: 'es/astun-candanchu', joint: 'Astún y Candanchú' },
    { id: 'astun', name: 'Astún', region: 'Huesca', lat: 42.80, lon: -0.50, base: 1700, top: 2300, liftradar: 'es/astun-candanchu', joint: 'Astún y Candanchú' },
    { id: 'cerler', name: 'Cerler', region: 'Huesca', lat: 42.57, lon: 0.54, base: 1500, top: 2630, liftradar: 'es/cerler' },
  ],
  'Pirineo catalán': [
    { id: 'baqueira-beret', name: 'Baqueira Beret', region: 'Lleida', lat: 42.70, lon: 0.95, base: 1500, top: 2610, liftradar: 'es/baqueira-beret' },
    { id: 'boi-taull', name: 'Boí Taüll', region: 'Lleida', lat: 42.48, lon: 0.87, base: 2020, top: 2750, liftradar: 'es/boi-taull' },
    { id: 'espot', name: 'Espot', region: 'Lleida', lat: 42.57, lon: 1.09, base: 1500, top: 2500, liftradar: 'es/espot' },
    { id: 'port-aine', name: 'Port Ainé', region: 'Lleida', lat: 42.43, lon: 1.21, base: 1650, top: 2440, liftradar: 'es/port-aine' },
    { id: 'tavascan', name: 'Tavascan', region: 'Lleida', lat: 42.67, lon: 1.21, base: 1750, top: 2250, liftradar: 'es/tavascan' },
    { id: 'port-del-comte', name: 'Port del Comte', region: 'Lleida', lat: 42.17, lon: 1.57, base: 1690, top: 2400 },
    { id: 'la-molina', name: 'La Molina', region: 'Girona', lat: 42.34, lon: 1.94, base: 1700, top: 2445, liftradar: 'es/la-molina' },
    { id: 'masella', name: 'Masella', region: 'Girona', lat: 42.35, lon: 1.90, base: 1600, top: 2535, liftradar: 'es/masella' },
    { id: 'vall-de-nuria', name: 'Vall de Núria', region: 'Girona', lat: 42.40, lon: 2.15, base: 1965, top: 2250, liftradar: 'es/vall-de-nuria' },
    { id: 'vallter', name: 'Vallter', region: 'Girona', lat: 42.43, lon: 2.27, base: 1960, top: 2535, liftradar: 'es/vallter' },
  ],
  'Andorra': [
    { id: 'grandvalira', name: 'Grandvalira', region: 'Andorra', lat: 42.55, lon: 1.68, base: 1710, top: 2640, liftradar: 'ad/grandvalira' },
    { id: 'pal-arinsal', name: 'Pal Arinsal', region: 'Andorra', lat: 42.56, lon: 1.46, base: 1550, top: 2560, liftradar: 'ad/pal-arinsal' },
    { id: 'ordino-arcalis', name: 'Ordino Arcalís', region: 'Andorra', lat: 42.64, lon: 1.49, base: 1940, top: 2625, liftradar: 'ad/ordino-arcalis' },
  ],
  'Sierra Nevada': [
    { id: 'sierra-nevada', name: 'Sierra Nevada', region: 'Granada', lat: 37.09, lon: -3.39, base: 2100, top: 3300, liftradar: 'es/sierra-nevada' },
  ],
  'Alpes: Los 3 Valles': [
    { id: 'courchevel', name: 'Courchevel', region: 'Francia', lat: 45.41, lon: 6.63, base: 1300, top: 2740, liftradar: 'fr/courchevel' },
    { id: 'meribel', name: 'Méribel', region: 'Francia', lat: 45.40, lon: 6.57, base: 1400, top: 2950, liftradar: 'fr/meribel' },
    { id: 'les-menuires', name: 'Les Menuires y Saint-Martin', region: 'Francia', lat: 45.32, lon: 6.54, base: 1450, top: 2850, liftradar: 'fr/les-menuires' },
    { id: 'val-thorens', name: 'Val Thorens y Orelle', region: 'Francia', lat: 45.30, lon: 6.58, base: 2300, top: 3230, liftradar: 'fr/val-thorens' },
  ],
  'Alpes: Dolomitas': [
    { id: 'cortina', name: 'Cortina d’Ampezzo', region: 'Italia', lat: 46.54, lon: 12.13, base: 1225, top: 2930, liftradar: 'it/cortina-d-ampezzo' },
    { id: 'plan-de-corones', name: 'Plan de Corones (Kronplatz)', region: 'Italia', lat: 46.74, lon: 11.95, base: 1000, top: 2275, liftradar: 'it/kronplatz' },
    { id: 'alta-badia', name: 'Alta Badia', region: 'Italia', lat: 46.55, lon: 11.87, base: 1325, top: 2550, liftradar: 'it/alta-badia' },
    { id: 'val-gardena', name: 'Val Gardena y Alpe di Siusi', region: 'Italia', lat: 46.55, lon: 11.76, base: 1235, top: 2520, liftradar: 'it/val-gardena' },
    { id: 'val-di-fassa', name: 'Val di Fassa', region: 'Italia', lat: 46.47, lon: 11.77, base: 1320, top: 2640, liftradar: 'it/val-di-fassa' },
    { id: 'carezza', name: 'Carezza', region: 'Italia', lat: 46.43, lon: 11.59, base: 1180, top: 2340, liftradar: 'it/carezza' },
    { id: 'arabba-marmolada', name: 'Arabba y Marmolada', region: 'Italia', lat: 46.47, lon: 11.87, base: 1445, top: 3270, liftradar: 'it/arabba-marmolada',
      depthAt: { name: 'Skiresort', url: 'https://www.skiresort.info/ski-resort/arabba-marmolada/snow-report' } },
    { id: 'tre-cime', name: 'Tre Cime (3 Zinnen)', region: 'Italia', lat: 46.71, lon: 12.38, base: 1130, top: 2200, liftradar: 'it/3-zinnen-dolomiten' },
    { id: 'fiemme-obereggen', name: 'Obereggen', region: 'Italia', lat: 46.38, lon: 11.53, base: 1550, top: 2160, liftradar: 'it/obereggen' },
    { id: 'val-di-fiemme', name: 'Val di Fiemme', region: 'Italia', lat: 46.31, lon: 11.50, base: 860, top: 2420, liftradar: 'it/val-di-fiemme' },
    { id: 'san-martino', name: 'San Martino di Castrozza', region: 'Italia', lat: 46.27, lon: 11.80, base: 1405, top: 2355, liftradar: 'it/san-martino-di-castrozza' },
    { id: 'rio-pusteria', name: 'Rio Pusteria (Gitschberg Jochtal)', region: 'Italia', lat: 46.85, lon: 11.66, base: 1350, top: 2510, liftradar: 'it/gitschberg-jochtal' },
    { id: 'alpe-lusia', name: 'Alpe Lusia y San Pellegrino', region: 'Italia', lat: 46.36, lon: 11.75, base: 1200, top: 2515, liftradar: 'it/alpe-lusia-san-pellegrino' },
    { id: 'civetta', name: 'Civetta', region: 'Italia', lat: 46.41, lon: 12.04, base: 1000, top: 2200, liftradar: 'it/civetta' },
  ],
};
const fromLiftRadar = ({ liftradar: id, joint }) => id && {
  name: 'LiftRadar', id, joint, url: `https://liftradar.eu/es/resort/${id}`, home: 'https://liftradar.eu/', license: 'CC BY 4.0',
  pause: 3600e3, // pide que cada archivo se lea como mucho una vez por hora
  depths: ['Abajo', 'Arriba'], // qué son sus dos espesores; en las demás fuentes, el mínimo y el máximo
};
export const RESORTS = Object.entries(CATALOG).flatMap(([area, list]) => list.map((r) => ({ ...r, area, bulletin: r.bulletin ?? fromLiftRadar(r) })));
export const AREAS = Object.keys(CATALOG);
export const resortById = (id) => RESORTS.find((r) => r.id === id);
/** Estaciones que comparten parte con esta, ella incluida. */
export const sharing = (resort) => RESORTS.filter((r) => r.bulletin?.url === resort.bulletin.url);
/** Si aún es pronto para volver a leer el parte: cada fuente tiene su pausa. */
export const tooSoon = ({ bulletin }, last, now = Date.now()) => last != null && now - Date.parse(last) < bulletin.pause;
/** Fecha de hoy (AAAA-MM-DD) en las estaciones: todas comparten la hora de Madrid. */
export const todayLocal = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now);
/** Hora local (HH:MM) en las estaciones. */
export const timeLocal = (now = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(now);
