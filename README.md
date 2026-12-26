# Ski Radar

Sigue una o varias estaciones de esquí y estima, para los próximos 15 días, la meteorología, el espesor y el estado de la nieve. La primera fase usa San Isidro (León) como estación de pruebas.

## Arrancar

Necesita Node.js 22.13 o posterior. No tiene dependencias que instalar.

```sh
npm start        # http://127.0.0.1:3000, con datos reales de Open-Meteo
npm run demo     # http://127.0.0.1:3001, con meteorología inventada y sin guardar nada
npm test
```

El seguimiento guarda una captura cada 6 horas **mientras el servidor está encendido**. Para no perder ninguna, tiene que correr en un equipo siempre activo.

| Variable | Por defecto | Uso |
|---|---|---|
| `PORT` | `3000` | Puerto |
| `HOST` | `127.0.0.1` | Interfaz. La app no tiene usuarios ni contraseña: no la abras a internet sin protegerla |
| `DB_PATH` | `ski-radar.db` | Base de datos SQLite |

## Qué calcula

Para cada estación, a tres altitudes (base, media y cima) y con cada modelo meteorológico:

- **Nieve en pista**, que se pisa cada noche: polvo, polvo dura, dura, primavera, húmeda, muy dura o hielo.
- **Nieve fuera de pista**: añade venteada y costra.
- **Nieve virgen**: nada, poca, probable o alta, según los centímetros recientes, el viento, el calor y la base.
- Nieve nueva, espesor, tiempo, viento y una nota de 0 a 100.
- **Fiabilidad**: baja con el plazo y con el desacuerdo entre modelos.

Se puede elegir entre Automático, ECMWF, GFS, ICON, GEM y Météo-France. Los de menor alcance no cubren los 15 días.

## Cómo lo calcula

1. `src/openmeteo.js` descarga los últimos 92 días y los 15 siguientes, ajustados a cada altitud.
2. `src/snow.js` simula el manto hora a hora: nevada, asentamiento, fusión, lluvia y rehielo.
3. `src/conditions.js` lo traduce a tipos de nieve, nieve virgen y nota. Aquí están todos los umbrales.
4. `src/tracker.js` repite el proceso cada 6 horas y guarda el resultado, para ver cómo cambia la previsión.

## Limitaciones

- Los umbrales salen de la bibliografía y del sentido común. **No están contrastados con partes reales.**
- No conoce la nieve producida, el pisado ni las acumulaciones por viento. Se corrige apuntando los espesores del parte.
- El viento se aumenta un 15 % en la cota media y un 30 % en la cima, una aproximación fija.
- A partir de unos 7 días, toma la previsión como tendencia.
- No valora el riesgo de aludes. Consulta el boletín oficial antes de salir de pista.
- Las coordenadas y cotas de `data/resorts.json` son aproximadas. Se pueden corregir o ampliar ahí.

Datos meteorológicos de [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), gratuitos para uso no comercial.
