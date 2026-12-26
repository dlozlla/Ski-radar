import { readFileSync } from 'node:fs';
import { openDb } from './src/db.js';
import { createTracker } from './src/tracker.js';
import { createApp } from './src/app.js';

const demo = process.env.DEMO === '1';
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';

const resorts = new Map(JSON.parse(readFileSync(new URL('data/resorts.json', import.meta.url))).map((r) => [r.id, r]));
const { fetchWeather } = await import(demo ? './src/demo.js' : './src/openmeteo.js');
const db = openDb(demo ? ':memory:' : process.env.DB_PATH ?? 'ski-radar.db');
db.seed('san-isidro');
const tracker = createTracker({ db, resorts, fetchWeather });

createApp({ db, tracker, resorts, demo }).listen(port, host, () => {
  console.log(`Ski Radar${demo ? ' (DEMO, datos inventados)' : ''}: http://${host}:${port}`);
  tracker.start();
});
