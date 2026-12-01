import path from 'node:path';
import { openDatabase } from './db';
import { createApp } from './app';

const port = Number(process.env.PORT ?? 3001);
const dbFile = process.env.DB_FILE ?? path.resolve('data', 'food-stock.db');
const db = openDatabase(dbFile);
const app = createApp(db, { staticDir: path.resolve('dist') });

app.listen(port, () => {
  console.log(`Food&Stock API en http://localhost:${port} (base de datos: ${dbFile})`);
});
