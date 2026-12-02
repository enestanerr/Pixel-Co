import cors from 'cors';
import express from 'express';
import { errorHandler } from './middleware/error.js';
import healthRouter from './routes/health.js';
import notesRouter from './routes/notes.js';
import usersRouter from './routes/users.js';

const { CORS_ORIGIN = 'http://localhost:5173' } = process.env;

export function createApp() {
  const app = express();
  app.use(cors({ origin: CORS_ORIGIN }));
  app.use(express.json());

  app.use('/health', healthRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/notes', notesRouter);

  app.use(errorHandler);
  return app;
}
