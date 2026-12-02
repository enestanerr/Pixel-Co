// Engine error model (docs/04 §9). API codes map to HTTP statuses; the store codes stop
// the engine at startup and never reach the API.
import type { ApiErrorCode as SharedApiErrorCode } from '@seyir/core';

export const API_ERROR_STATUS = {
  unauthorized: 401,
  'forbidden-origin': 403,
  'not-found': 404,
  'invalid-request': 422,
  conflict: 409,
  'outside-project': 403,
  'file-hidden': 403,
  'too-large': 413,
  unavailable: 503,
} as const satisfies Record<SharedApiErrorCode, number>;

export type ApiErrorCode = keyof typeof API_ERROR_STATUS;
export type ErrorCode = ApiErrorCode | 'store-too-new' | 'store-migration' | 'port-in-use' | 'already-running';

export class SeyirError extends Error {
  readonly code: ErrorCode;
  readonly detail: string | undefined;

  constructor(code: ErrorCode, message: string, detail?: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.detail = detail;
  }
}
