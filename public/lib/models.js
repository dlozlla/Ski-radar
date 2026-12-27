// Modelos meteorológicos que se pueden elegir. `id` es el identificador de Open-Meteo.
export const MODELS = [
  { id: 'best_match', name: 'Automático', org: 'Open-Meteo', note: 'Combina el mejor modelo disponible para cada zona y plazo. Recomendado.' },
  { id: 'ecmwf_ifs025', name: 'ECMWF IFS', org: 'Centro Europeo', note: 'Referencia mundial a medio plazo. Llega a 15 días.' },
  { id: 'gfs_seamless', name: 'GFS', org: 'NOAA, EE. UU.', note: 'Global americano. Llega a 16 días y suele variar más entre pasadas.' },
  { id: 'icon_seamless', name: 'ICON', org: 'DWD, Alemania', note: 'Buen detalle a corto plazo en Europa. Llega a unos 7 días.' },
  { id: 'gem_seamless', name: 'GEM', org: 'Canadá', note: 'Global canadiense, útil como contraste. Llega a unos 10 días.' },
  { id: 'meteofrance_seamless', name: 'Météo-France', org: 'ARPEGE / AROME', note: 'Alta resolución a muy corto plazo. Llega a unos 4 días.' },
];
export const AUTO = 'best_match';
