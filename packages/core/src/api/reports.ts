// Reports (docs/15 §5, docs/18 §6, decision 0031): made from events without calling a model, from
// data the secret filter has already seen. Expert detail (commands, paths) is off by default, since
// a report is made to be sent to someone. The engine answers the file itself; the person chooses
// where it goes (the browser's save dialog, or `--out` on the command line). Nothing is uploaded.
import { z } from 'zod';
import { LANGS } from '../i18n/index.ts';

export const REPORT_KINDS = ['session', 'day', 'project'] as const;
export const ReportKind = z.enum(REPORT_KINDS);
export type ReportKind = z.infer<typeof ReportKind>;

export const REPORT_FORMATS = ['md', 'html'] as const;
export const ReportFormat = z.enum(REPORT_FORMATS);
export type ReportFormat = z.infer<typeof ReportFormat>;

/** The project status report is one HTML file with its images inside (docs/15 §5). */
export const REPORT_FORMATS_BY_KIND: Readonly<Record<ReportKind, readonly ReportFormat[]>> = {
  session: ['md', 'html'],
  day: ['md', 'html'],
  project: ['html'],
};

/** A report never grows past this; the project report drops screenshots first to stay under it. */
export const REPORT_BYTES_MAX = 20 * 1024 * 1024;
/** The project report embeds at most this many screenshots, from the last checkpoint that has them. */
export const REPORT_SHOTS_MAX = 6;

export const REPORT_CONTENT_TYPES: Readonly<Record<ReportFormat, string>> = {
  md: 'text/markdown; charset=utf-8',
  html: 'text/html; charset=utf-8',
};

/** Every HTML report carries this policy in a `meta` element: no script, no request, images inline. */
export const REPORT_HTML_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";

/**
 * `POST /api/v1/projects/:id/reports` (`session`, `project`) and `POST /api/v1/reports` (`day`).
 * `session` needs `sessionId` (a session of that project); `day` needs `day`, a local calendar day.
 */
export const ReportRequest = z
  .object({
    kind: ReportKind,
    format: ReportFormat,
    expert: z.boolean().optional(),
    sessionId: z.string().min(1).max(200).optional(),
    day: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    lang: z.enum(LANGS).optional(),
  })
  .strict();
export type ReportRequest = z.infer<typeof ReportRequest>;

/** The file name the reply suggests (`Content-Disposition`): ASCII, no path, the format's extension. */
export const REPORT_FILE_NAME = /^[a-z0-9][a-z0-9-]{0,99}\.(md|html)$/;
