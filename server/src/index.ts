import { createApp } from './app.js';
import { openDatabase } from './db.js';
import { env } from './env.js';

const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  console.error('Log Lens needs Node.js 22 or newer (it uses node:sqlite).');
  process.exit(1);
}

const db = openDatabase(env.databasePath);
const app = createApp(db, {
  samplesDir: env.samplesDir,
  clientDist: env.clientDist,
  origins: env.origins,
});

app.listen(env.port, () => {
  console.log(`Log Lens listening on http://localhost:${env.port}`);
});
