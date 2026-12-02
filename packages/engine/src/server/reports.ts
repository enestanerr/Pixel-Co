// Reports (docs/15 §5, decision 0031 item 16). `POST /api/v1/projects/:id/reports` makes a session or a
// project report, `POST /api/v1/reports` a day report. The answer is the file itself, to be saved where
// the person chooses; the engine writes nothing. Every route needs the token, as every other one does.
import {
  brand,
  type Lang,
  REPORT_CONTENT_TYPES,
  REPORT_FILE_NAME,
  REPORT_FORMATS_BY_KIND,
  REPORT_HTML_CSP,
  type RenderedReport,
  ReportRequest,
} from '@seyir/core';
import type { Context, Hono } from 'hono';
import type { ReportService } from '../reports/service.ts';
import { body, langOf, problem } from './http.ts';

export interface ReportRoutesDeps {
  reports: Pick<ReportService, 'knows' | 'session' | 'day' | 'project'>;
  /** The engine's language, when the request names none. */
  lang?: () => Lang | undefined;
}

export const REPORTS_PATH = '/api/v1/reports';
export const projectReportsPath = (projectId: string): string =>
  `/api/v1/projects/${encodeURIComponent(projectId)}/reports`;

const BODY_BYTES = 4096;

/** A calendar day that exists (`2026-02-30` does not). */
export function isCalendarDay(day: string): boolean {
  const [y, m, d] = day.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) return false;
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
}

/** The report as the reply: its bytes, its type, a file name to save it by, never sniffed or kept. */
export function reportResponse(report: RenderedReport): Response {
  const bytes = new TextEncoder().encode(report.text);
  const format = report.fileName.endsWith('.html') ? 'html' : 'md';
  const name = REPORT_FILE_NAME.test(report.fileName) ? report.fileName : `${brand.cli}-report.${format}`;
  return new Response(bytes, {
    status: 200,
    headers: {
      'content-type': REPORT_CONTENT_TYPES[format],
      'content-disposition': `attachment; filename="${name}"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
      'content-length': String(bytes.byteLength),
      ...(format === 'html' ? { 'content-security-policy': REPORT_HTML_CSP } : {}),
    },
  });
}

export function mountReports(app: Hono, deps: ReportRoutesDeps): void {
  const { reports } = deps;
  const langFor = (c: Context, asked: Lang | undefined): Lang => asked ?? deps.lang?.() ?? langOf(c);

  app.post('/api/v1/projects/:id/reports', async (c) => {
    const req = await body(c, ReportRequest, BODY_BYTES);
    if (!req.ok) return req.response;
    const projectId = c.req.param('id');
    const { kind, format } = req.data;
    if (kind === 'day') return problem(c, 'invalid-request', 'kind');
    if (!REPORT_FORMATS_BY_KIND[kind].includes(format)) return problem(c, 'invalid-request', 'format');
    const ask = { lang: langFor(c, req.data.lang), format, expert: req.data.expert === true };
    if (kind === 'project') {
      const made = await reports.project(projectId, ask);
      return made.ok ? reportResponse(made.report) : problem(c, 'not-found');
    }
    const sessionId = req.data.sessionId;
    // Asked without a session: the project still has to exist before the session is missed.
    if (sessionId === undefined) {
      return reports.knows(projectId) ? problem(c, 'invalid-request', 'session') : problem(c, 'not-found');
    }
    const made = await reports.session(projectId, sessionId, ask);
    if (made.ok) return reportResponse(made.report);
    return made.miss === 'project' ? problem(c, 'not-found') : problem(c, 'invalid-request', 'session');
  });

  app.post(REPORTS_PATH, async (c) => {
    const req = await body(c, ReportRequest, BODY_BYTES);
    if (!req.ok) return req.response;
    const { kind, format, day } = req.data;
    if (kind !== 'day') return problem(c, 'invalid-request', 'kind');
    if (!REPORT_FORMATS_BY_KIND[kind].includes(format)) return problem(c, 'invalid-request', 'format');
    if (day === undefined || !isCalendarDay(day)) return problem(c, 'invalid-request', 'day');
    const report = await reports.day(day, {
      lang: langFor(c, req.data.lang),
      format,
      expert: req.data.expert === true,
    });
    return reportResponse(report);
  });
}
