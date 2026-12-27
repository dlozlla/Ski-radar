# Ski Radar

Sigue una o varias estaciones de esquí y estima la meteorología, el espesor y el estado de la nieve. La primera fase usa San Isidro (León) como estación de pruebas: su parte de nieve se lee solo y corrige la previsión.

Está pensada para el móvil, con cuatro pestañas: **Previsión** (el mejor día, la semana de un vistazo y el detalle del día que toques), **Parte**, **Estaciones** y **Ajustes**.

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
- **Noche previa, mañana y tarde** de cada uno de los próximos 6 días: tiempo, temperatura, sensación térmica, nieve, lluvia, cota de nieve y viento.

Cada jornada va de cierre a cierre, de las 18 h de la víspera a las 18 h: lo que nieva por la noche cuenta para la mañana siguiente, que es cuando se esquía.

La **fiabilidad** baja con el plazo y con el desacuerdo entre modelos. Se puede elegir entre Automático, ECMWF, GFS, ICON, GEM y Météo-France.

## El parte de la estación

El de San Isidro se lee cada hora, de día, de [San-Isidro.NET](https://www.san-isidro.net/actual/estado). En las demás estaciones, o si el automático se equivoca, se pueden apuntar a mano los espesores, el estado de las pistas o las dos cosas: lo apuntado manda.

El cálculo sigue a partir del parte:

- **Espesor**: sustituye al calculado, y después se suman nevadas y se restan asentamiento y fusión.
- **Estado**: manda ese día. Después evoluciona (el polvo pasa a polvo dura y luego a dura; la húmeda, si hiela, a hielo) y deja de contar si nieva, llueve, funde o pasan 5 días. No cambia lo que se estima fuera de pista.

La pestaña Parte enseña qué espesor calculaba la app antes de corregirse, para ver cuánto se equivoca.

Para añadir el parte de otra estación: su dirección en `public/lib/resorts.js` y un lector en `src/bulletins.js`.

## Hasta dónde llega la previsión

La app no rellena lo que un modelo no da, y baja el detalle según la antelación:

| Días | Qué se muestra | Modelos disponibles |
|---|---|---|
| 1 a 7 | Nota y detalle completo | Los que lleguen: Météo-France unos 4 días, ICON unos 7 |
| 8 a 10 | Tendencia: horquilla entre modelos | ECMWF, GFS y GEM |
| 11 a 15 | Muy incierto: horquilla, solo si se pide | ECMWF y GFS |

ECMWF da un valor cada 6 horas a partir del sexto día; Open-Meteo interpola las horas intermedias. Si un modelo no da rachas, se estiman a partir del viento medio y se indica.

## Dónde está cada cosa

| Archivo | Contenido |
|---|---|
| `src/worker.js` | API y tarea programada |
| `src/jobs.js` | Qué descargar y cuándo |
| `src/bulletins.js` | Lectura del parte de cada estación |
| `src/db.js` | Tablas y consultas de D1 |
| `src/auth.js` | Contraseña y sesión |
| `public/app.js`, `public/ui/` | Navegación y una vista por pestaña |
| `public/source.js` | De dónde salen los datos |
| `public/lib/report.js` | Reúne modelos, altitudes y partes |
| `public/lib/snow.js` | Simulación del manto hora a hora |
| `public/lib/conditions.js` | Tipos de nieve, nieve virgen y nota. Aquí están los umbrales |
| `public/lib/resorts.js` | Catálogo de estaciones |

## Limitaciones

- Los umbrales salen de la bibliografía y del sentido común. **Aún no están contrastados con una temporada de partes reales.**
- No conoce la nieve producida, el pisado ni las acumulaciones por viento. Lo corrige el parte.
- El parte se lee de una página pensada para personas: si cambia de diseño, habrá que ajustar el lector. La app avisa y sigue con el último parte.
- El viento se aumenta un 15 % en la cota media y un 30 % en la cima, una aproximación fija.
- No valora el riesgo de aludes. Consulta el boletín oficial antes de salir de pista.
- Las coordenadas y cotas del catálogo son aproximadas.

Datos meteorológicos de [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), gratuitos para uso no comercial.
