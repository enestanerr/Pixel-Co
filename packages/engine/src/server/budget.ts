// The budget brake's routes (docs/18 §6, decision 0031 items 10 and 17): where each threshold stands
// for a session, a project or the whole account, and "continue this once" for a session. Behind the
// token, Host and Origin checks like every route; no CORS header; nothing is cached.
import { BudgetContinueBody, BudgetQuery, type BudgetStatus } from '@seyir/core';
import type { Hono } from 'hono';
import type { BudgetService } from '../budget/service.ts';
import { body, problem, query } from './http.ts';

export const BUDGET_PATH = '/api/v1/budget';
export const BUDGET_CONTINUE_PATH = '/api/v1/budget/continue';
/** Bytes the continue body may have: one session id. */
const BODY_BYTES = 1024;

export interface BudgetRoutesDeps {
  budget: Pick<BudgetService, 'status' | 'continueOnce'>;
}

export function mountBudget(app: Hono, deps: BudgetRoutesDeps): void {
  app.get(BUDGET_PATH, (c) => {
    const q = query(c, BudgetQuery);
    if (!q.ok) return q.response;
    const res: BudgetStatus = deps.budget.status(q.data);
    c.header('cache-control', 'no-store');
    return c.json(res);
  });

  app.post(BUDGET_CONTINUE_PATH, async (c) => {
    const req = await body(c, BudgetContinueBody, BODY_BYTES);
    if (!req.ok) return req.response;
    const res = deps.budget.continueOnce(req.data.sessionId);
    if (!res.ok) return res.why === 'session' ? problem(c, 'not-found', 'session') : problem(c, 'conflict', res.why);
    c.header('cache-control', 'no-store');
    return c.json(res.status);
  });
}
