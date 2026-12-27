# Ski Radar

Sigue una o varias estaciones de esquí y estima, para los próximos 15 días, la meteorología, el espesor y el estado de la nieve. La primera fase usa San Isidro (León) como estación de pruebas.

Funciona en el plan gratuito de Cloudflare. **[Guía: qué es cada pieza y cómo desplegarla](docs/cloudflare.md)**.

El catálogo incluye 42 estaciones: Cordillera Cantábrica y Galicia, Pirineo aragonés y catalán, Andorra, Sierra Nevada, Los 3 Valles y Dolomitas.

## En local

Necesita Node.js 22.13 o posterior.

```sh
npm install
cp .dev.vars.example .dev.vars   # contraseña para pruebas en local
npm run dev                      # http://localhost:8787, con Worker y base de datos simulados
npm test
```

Con `?demo` al final de la dirección, la app usa meteorología inventada y no necesita contraseña ni servidor.

En local las tareas programadas no se lanzan solas: usa el botón «Actualizar».

## Qué calcula

Para cada estación, a tres altitudes (base, media y cima) y con cada modelo meteorológico:

- **Nieve en pista**, que se pisa cada noche: polvo, polvo dura, dura, primavera, húmeda, muy dura o hielo.
- **Nieve fuera de pista**: añade venteada y costra.
- **Nieve virgen**: nada, poca, probable o alta, según los centímetros recientes, el viento, el calor y la base.
- Nieve nueva, espesor, tiempo, viento y una nota de 0 a 100.
- **Fiabilidad**: baja con el plazo y con el desacuerdo entre modelos.

Se puede elegir entre Automático, ECMWF, GFS, ICON, GEM y Météo-France. Los de menor alcance no cubren los 15 días.

## Dónde está cada cosa

| Archivo | Contenido |
|---|---|
| `src/worker.js` | API y tarea programada |
| `src/jobs.js` | Qué descargar y cuándo |
| `src/db.js` | Tablas y consultas de D1 |
| `src/auth.js` | Contraseña y sesión |
| `public/app.js`, `public/source.js` | Interfaz y origen de los datos |
| `public/lib/snow.js` | Simulación del manto hora a hora |
| `public/lib/conditions.js` | Tipos de nieve, nieve virgen y nota. Aquí están los umbrales |
| `public/lib/resorts.js` | Catálogo de estaciones |

## Limitaciones

- Los umbrales salen de la bibliografía y del sentido común. **No están contrastados con partes reales.**
- No conoce la nieve producida, el pisado ni las acumulaciones por viento. Se corrige apuntando los espesores del parte.
- El viento se aumenta un 15 % en la cota media y un 30 % en la cima, una aproximación fija.
- A partir de unos 7 días, toma la previsión como tendencia.
- No valora el riesgo de aludes. Consulta el boletín oficial antes de salir de pista.
- Las coordenadas y cotas del catálogo son aproximadas.

Datos meteorológicos de [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), gratuitos para uso no comercial.
