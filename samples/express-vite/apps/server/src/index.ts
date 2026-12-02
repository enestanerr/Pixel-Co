import { createApp } from './app.js';
import { pool } from './db.js';

const port = Number(process.env.PORT ?? '3000');
const app = createApp();

const server = app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});

process.on('SIGTERM', () => {
  server.close(() => {
    void pool.end();
  });
});
