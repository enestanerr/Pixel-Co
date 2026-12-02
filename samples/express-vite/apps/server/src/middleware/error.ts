import type { ApiError } from '@demo/shared';
import type { ErrorRequestHandler } from 'express';

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error(err);
  const body: ApiError = { error: 'internal server error' };
  res.status(500).json(body);
};
