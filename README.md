# Ski Radar

Sigue una o varias estaciones de esquí y estima la meteorología, el espesor y el estado de la nieve. El parte de cada estación se lee solo y corrige la previsión.

Está pensada para el móvil, con cuatro pestañas: **Previsión** (el mejor día, la semana de un vistazo y el detalle del día que toques), **Parte**, **Estaciones** y **Ajustes**.

No hay cuentas ni contraseña: cada dispositivo guarda su propia lista de estaciones.

Funciona en el plan gratuito de Cloudflare. **[Guía: qué es cada pieza y cómo desplegarla](docs/cloudflare.md)**.

El catálogo incluye 43 estaciones: Cordillera Cantábrica y Galicia, Pirineo aragonés y catalán, Andorra, Sierra Nevada, Los 3 Valles y Dolomitas.

## En local

Necesita Node.js 22.13 o posterior.

```sh
npm install
npm run dev   # http://localhost:8787, con Worker y base de datos simulados
npm test
```

Con `?demo` al final de la dirección, la app usa meteorología inventada y no necesita servidor.

En local las tareas programadas no se lanzan solas. Al elegir una estación se descargan sus datos y, una hora después, aparece el botón «Actualizar».

## Qué calcula

Para cada estación, a tres altitudes (base, media y cima) y con cada modelo meteorológico:

- **Nieve en pista**, que se pisa cada noche: polvo, polvo dura, dura, primavera, húmeda, muy dura o hielo.
- **Nieve fuera de pista**: añade venteada y costra.
- **Nieve virgen**: nada, poca, probable o alta, según los centímetros recientes, el viento, el calor y la base.
- Nieve nueva, espesor, tiempo y viento.
- **Cómo será el día para esquiar**: una cara dice si es bueno, regular o malo, y una estrella señala el mejor. Por dentro es una nota de 0 a 100 que no se enseña: a partir de 65 es bueno y, por debajo de 45, malo.
- **Noche previa, mañana y tarde** de cada uno de los próximos 6 días: tiempo, temperatura, sensación térmica, nieve, lluvia, cota de nieve y viento.

Cada jornada va de cierre a cierre, de las 18 h de la víspera a las 18 h: lo que nieva por la noche cuenta para la mañana siguiente, que es cuando se esquía. El icono del tiempo, en cambio, es el de las horas de esquí (9 a 17 h). Por eso puede haber un día de sol con mucha nieve nueva: una luna avisa de que la mayor parte cae antes de abrir.

Se puede elegir entre Automático, ECMWF, GFS, ICON, GEM y Météo-France. La **fiabilidad** baja con el plazo y con el desacuerdo entre ellos.

La semana avisa cuando los modelos **no coinciden** en algo que cambia los planes. Tienen que ser al menos dos los que se aparten de lo que se ve, porque uno suelto se sale a menudo:

- **El día**, si unos dan un día bueno y otros regular o malo, por ejemplo, y las notas se apartan 30 puntos o más: la cara sale hueca y con borde discontinuo.
- **La nieve nueva**, si se apartan 10 cm o más y una de las dos cantidades no llega a un tercio de la otra: sale la horquilla, por ejemplo «0–31 cm», y la barra solo se rellena hasta lo que dan todos.

Esos días la fiabilidad es baja. Si le pasa al mejor día de la semana, se dice arriba. Al pie de la semana, una línea explica qué significa el punteado.

## El parte de la estación

Se lee solo de dos fuentes:

- **San Isidro**, de [San-Isidro.NET](https://www.san-isidro.net/actual/estado), cada hora de 7 a 21 h.
- **Las demás**, de [LiftRadar](https://liftradar.eu), que reúne los partes de unas mil estaciones europeas, a las 9, a las 10 y a las 14 h. Solo falta Port del Comte, que no está.

LiftRadar también tiene San Isidro, pero sin espesor ni tipo de nieve, que son los dos datos que corrigen la previsión.

Lo que una estación no publica no se rellena: la app lo dice y sigue con su cálculo. El 27 de diciembre de 2026, de las 41 estaciones del catálogo que se leen de LiftRadar, 33 daban el espesor y 12 el tipo de nieve. El espesor viene sin fecha: la app busca en el historial de LiftRadar desde qué día es el mismo, y corrige desde entonces.

La app avisa si el espesor lleva 4 días o más sin cambiar, o si la estación no ha tocado su parte en ese tiempo. Un espesor repetido no siempre está atrasado, así que se sigue usando. Arabba y Marmolada no publica el suyo en LiftRadar: el parte enlaza la página de Skiresort donde mirarlo, para apuntarlo a mano. No se lee sola porque esa web rechaza las lecturas automáticas.

Si falta algo o el automático se equivoca, se pueden apuntar a mano los espesores, el estado de las pistas o las dos cosas. Lo apuntado manda, y vale para todos los que usan la app.

El cálculo sigue a partir del parte:

- **Espesor**: sustituye al calculado. Esa nieve cuenta como ya pisada, así que casi no se asienta más: después se suman nevadas, que sí se asientan, y se resta la fusión.
- **Estado**: manda ese día. Después evoluciona (el polvo pasa a polvo dura y luego a dura; la húmeda, si hiela, a hielo) y deja de contar si nieva, llueve, funde o pasan 5 días. No cambia lo que se estima fuera de pista.

La pestaña Parte enseña qué espesor calculaba la app antes de corregirse, para ver cuánto se equivoca.

Para añadir una estación basta una línea en `public/lib/resorts.js`, con su identificador si está en LiftRadar. Una fuente nueva necesita además un lector en `src/bulletins.js`.

## Hasta dónde llega la previsión

La app no rellena lo que un modelo no da, y baja el detalle según la antelación:

| Días | Qué se muestra | Modelos disponibles |
|---|---|---|
| 1 a 7 | Cara del día y detalle completo | Los que lleguen: Météo-France unos 4 días, ICON unos 7 |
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
| `src/list.js` | Lista de estaciones de cada dispositivo |
| `public/app.js`, `public/ui/` | Navegación y una vista por pestaña |
| `public/source.js` | De dónde salen los datos |
| `public/lib/report.js` | Reúne modelos, altitudes y partes |
| `public/lib/snow.js` | Simulación del manto hora a hora |
| `public/lib/conditions.js` | Tipos de nieve, nieve virgen y nota del día. Aquí están los umbrales |
| `public/lib/resorts.js` | Catálogo de estaciones |

## Limitaciones

- Los umbrales salen de la bibliografía y del sentido común. **Aún no están contrastados con una temporada de partes reales.**
- La lista de estaciones vive en cada navegador: se pierde si se borran sus datos y no pasa sola de un dispositivo a otro.
- Cualquiera que tenga la dirección puede apuntar partes a mano, o quitarlos.
- No conoce la nieve producida, el pisado de las nevadas posteriores al parte ni las acumulaciones por viento. Lo corrige el parte.
- Los partes pueden llegar tarde o con errores: la app dice de cuándo son y enlaza la web de cada estación. Si una fuente cambia de formato, avisa y sigue con el último parte hasta que se ajuste el lector.
- Formigal y Panticosa, y Astún y Candanchú, publican un solo parte para las dos.
- El viento se aumenta un 15 % en la cota media y un 30 % en la cima, una aproximación fija.
- No valora el riesgo de aludes. Consulta el boletín oficial antes de salir de pista.
- Las coordenadas y cotas del catálogo son aproximadas. Están contrastadas con [OpenSkiMap](https://openskimap.org/) (© colaboradores de OpenStreetMap, ODbL).

Datos meteorológicos de [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), gratuitos para uso no comercial. Partes de [San-Isidro.NET](https://www.san-isidro.net/) y de [LiftRadar](https://liftradar.eu) (liftradar.eu, CC BY 4.0); la app cita en cada parte las fuentes que indica LiftRadar.
