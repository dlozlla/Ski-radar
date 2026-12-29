# Ski Radar en Cloudflare

## Cómo encajan las piezas

```
                 cada minuto
 Cron Trigger ───────────────► Worker ──── descarga ──┬─► partes de nieve
                                 │ ▲                  └─► Open-Meteo
                          guarda ▼ │ lee                      ▲
                                 D1                           │ plan B, si la
                                   │ /api/...                 │ captura falta o es vieja
 Archivos estáticos ─────────► Tu navegador ──────────────────┘
 (HTML, CSS, JS)                calcula la nieve
```

### Archivos estáticos (`public/`)
La página en sí. Cloudflare la sirve desde el centro de datos más cercano, sin ejecutar código. El archivo `_headers` añade cabeceras de seguridad: entre ellas, la página solo puede conectarse a tu Worker y a Open-Meteo. También pide a los buscadores que no la muestren.

### Worker (`src/worker.js`)
Un programa que no vive en un servidor fijo: Cloudflare lo arranca cuando hace falta y lo para después. Tiene dos entradas:

- `fetch`: responde a las peticiones que no son un archivo, es decir, `/api/...`.
- `scheduled`: la ejecuta el reloj.

El plan gratuito da **10 ms de CPU por ejecución**. Esperar a la red no cuenta, pero interpretar los datos y simular la nieve sí, y no cabría. Por eso el Worker guarda la respuesta de Open-Meteo como texto y el cálculo lo hace tu navegador. El parte de nieve es pequeño, así que ese sí lo interpreta el Worker (`src/bulletins.js`) y guarda solo los datos.

### Cron Trigger
El reloj. Está en `wrangler.jsonc`: `* * * * *` significa «cada minuto». Cada vez se hace como mucho **una** descarga, la más atrasada (`src/jobs.js`). La previsión de cada estación se renueva cada 6 horas y el historial de nieve cada 24: son 5 descargas al día por estación. El parte se lee cuando su fuente trae novedades: tres veces al día en LiftRadar, que pide no consultar cada archivo más de una vez por hora (son dos archivos pequeños, el parte y el historial de espesores, en la misma ejecución), y cada hora, de 7 a 21 h, en San Isidro. Si añades muchas a la vez, las cinco primeras se descargan al momento y el resto hace cola, a unos 2 minutos cada una.

### D1 (`src/db.js`)
SQLite gestionado por Cloudflare. Guarda qué estaciones hay que descargar, las capturas de los últimos 8 días (todas las recientes y una diaria de las anteriores) y los partes, tanto los leídos (el último de cada día) como los apuntados a mano, que valen para todos. El Worker la recibe como `env.DB`: esa conexión se llama *binding* y evita tener direcciones o claves en el código.

Las tablas se crean solas en el primer uso. En proyectos mayores se usan *migraciones*, archivos SQL numerados.

### La lista de cada dispositivo (`src/list.js`)
Va en una *cookie*: un dato pequeño que el Worker le da al navegador y que este le devuelve en cada petición. El Worker lee ahí qué estaciones sigue ese dispositivo y responde con sus datos, pero no guarda la lista ni sabe de quién es. Por eso no hacen falta cuentas.

La pone el Worker, y no la propia página, porque [Safari borra lo que guarda una página](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/) si pasan 7 días sin usarla. La cookie dura 400 días, el máximo, y se alarga sola al usar la app.

### Qué puede hacer quien encuentre la dirección
Ver la app, elegir sus estaciones y apuntar o quitar partes a mano. No puede ver ni cambiar las listas de los demás.

Tampoco puede gastar el cupo de las fuentes pulsando «Actualizar»: si la última descarga es reciente, el Worker no la repite (`justTried`, en `src/jobs.js`).

### Wrangler y Workers Builds
Wrangler es la herramienta de línea de comandos de Cloudflare, y `wrangler.jsonc` describe todo lo anterior. Workers Builds la ejecuta por ti cada vez que cambia el código en GitHub:

- En la rama de producción publica la app (`npx wrangler deploy`).
- En las demás crea una [versión previa](https://developers.cloudflare.com/workers/previews/) (`npx wrangler preview`), una copia aparte que no toca la app publicada. De ahí sale la comprobación «Workers Builds» de cada PR: en verde, las pruebas pasan, el código compila y Cloudflare lo acepta.

Las versiones previas no heredan la configuración de la app. Aquí van vacías a propósito (`"previews": {}`): sin base de datos y sin dirección pública. Sirven para comprobar, no para abrirlas.

### Las pruebas, antes de publicar
Wrangler ejecuta `npm test` antes de publicar y antes de crear cada versión previa. Lo pide `build.command`, en `wrangler.jsonc`, así que no hay nada que configurar en el panel. Si falla una prueba, Wrangler se para y no sube nada:

- **En una PR**, la comprobación «Workers Builds» sale en rojo. Con la regla de abajo, GitHub no deja fusionarla.
- **En la rama de producción**, el despliegue se cancela y sigue funcionando la última versión publicada. También vale si publicas a mano con `npm run deploy`. Hasta que se arregle la prueba no se publica ningún otro cambio.

La regla se crea una sola vez, en el repositorio de GitHub. Sin ella, el rojo es solo un aviso:

1. Abre **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
2. Ponle un nombre y cambia **Enforcement status** a **Active**. Deja vacía la **Bypass list**: quien esté en ella se salta la regla.
3. En **Target branches**, pulsa **Add target → Include default branch**.
4. Marca **Require status checks to pass**, pulsa **Add checks**, escribe `Workers Builds: ski-radar` y elígela.
5. Pulsa **Create**.

## Primer despliegue, solo con el navegador

Los nombres del panel pueden variar un poco.

1. Crea una cuenta en <https://dash.cloudflare.com/sign-up>. El plan gratuito basta.
2. Ve a **Workers & Pages → Create application** y elige importar un repositorio de GitHub. Autoriza el acceso a `Ski-radar`.
3. Comprueba la configuración:
   - Nombre: `ski-radar`. Tiene que coincidir con el de `wrangler.jsonc`.
   - Rama de producción: la que contenga este código.
   - Comando de compilación: vacío. Las pruebas no van aquí: las lanza Wrangler al desplegar.
   - Comando de despliegue: `npx wrangler deploy`.
4. Despliega. Así se crean el Worker, la base de datos y la tarea programada.
5. Abre la dirección `https://ski-radar.<tu-subdominio>.workers.dev` y elige tus estaciones. Sus datos se descargan en ese momento; si eliges más de cinco que nadie seguía, el resto llega en unos minutos.

En el iPhone: Safari → Compartir → **Añadir a pantalla de inicio**. Ese icono tiene su propia lista, aparte de la de Safari.

## Para curiosear

- **Logs** del Worker: cada ejecución del reloj y los errores de descarga.
- **Metrics**: compara el tiempo de CPU con el límite de 10 ms.
- **Storage & Databases → D1 → Console**: prueba `SELECT resort, forecast_at, forecast_error FROM followed;` o `SELECT resort, count(*), max(fetched_at) FROM captures GROUP BY resort;`. Los partes leídos están en `SELECT resort, date, body FROM bulletins ORDER BY date DESC;`

## Si algo falla

| Síntoma | Qué mirar |
|---|---|
| Ha desaparecido tu lista de estaciones | Se pierde si borras los datos del navegador o si navegas en privado. Vuelve a elegirlas: sus datos siguen en el servidor |
| «La última lectura automática falló» en la pestaña Parte | La fuente del parte no responde o ha cambiado. En el segundo caso hay que ajustar `src/bulletins.js`. Mientras, puedes apuntar el parte a mano |
| La comprobación «Workers Builds» de una PR sale en rojo | Falla una prueba, la rama no compila o Cloudflare no la acepta. El motivo está en el registro; si es una prueba, busca `✖`. La app publicada sigue igual |
| Has fusionado un cambio y la app no se actualiza | Mira el último despliegue en el panel del Worker. Si falló una prueba, no se publicó: arréglala en otra PR |
| «Open-Meteo respondió 429» | Cupo agotado. La página pide los datos por su cuenta y el Worker lo reintenta cada hora |
| «Exceeded CPU time limit» en los logs | El Worker ha pasado de 10 ms: hay que revisar `src/jobs.js` |
| El despliegue falla al crear D1 | El token del despliegue puede no tener permiso de edición de D1. Se añade en **My Profile → API Tokens** |

## Límites gratuitos: cuántas estaciones caben

Solo cuentan las estaciones **distintas que alguien ha elegido alguna vez**, no las del catálogo. Se siguen descargando aunque ya nadie las tenga en su lista. Consultado en diciembre de 2026:

| Límite | Gasto por estación | Caben |
|---|---|---|
| Open-Meteo: [10.000 llamadas al día](https://open-meteo.com/en/pricing) | Unas 80 (estimación: cuentan variables, días y altitudes) | Unas 120 |
| [D1](https://developers.cloudflare.com/d1/platform/limits/): 500 MB por base de datos | Unos 4 MB | Unas 120 |
| Reloj: 1.440 ejecuciones al día | 8, o 20 en San Isidro | Unas 180 |
| [Workers](https://developers.cloudflare.com/workers/platform/limits/): 100.000 peticiones al día | Las mismas, más las visitas | De sobra |

Si algún día hicieran falta más, lo primero sería renovar las previsiones cada 12 horas en `src/jobs.js`.
