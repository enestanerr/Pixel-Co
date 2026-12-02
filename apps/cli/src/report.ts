// `report session <id> | day <YYYY-MM-DD> | project [--dir <folder>] [--format md|html] [--expert] --out <file>`
// (docs/15 §5, decision 0031 item 16): asks the running engine for a report and writes it to the one file
// the person named. An existing file is never overwritten. The engine makes the report without a model,
// from what it keeps; expert detail (commands, paths) is off unless `--expert` is given.
import fs from 'node:fs';
import path from 'node:path';
import {
  brand,
  type Lang,
  REPORT_FORMATS_BY_KIND,
  ReportFormat,
  ReportKind,
  type ReportRequest,
  t,
  withoutControls,
} from '@seyir/core';
import { EngineClient, findEngine, isCalendarDay, resolveProject } from '@seyir/engine';
import { homeOf, tilde } from './common.ts';
import type { CliIo } from './main.ts';

interface Asked {
  kind: ReportKind;
  /** The session id or the day. */
  arg?: string;
  format?: string;
  expert: boolean;
  out?: string;
  dir?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Parsed = { ok: true; asked: Asked } | { ok: false; line: string };

function parse(args: readonly string[], lang: Lang): Parsed {
  const usage = { ok: false as const, line: t(lang, 'cli.report.usage', { cli: brand.cli }) };
  const [first, ...rest] = args;
  const kind = ReportKind.safeParse(first);
  if (!kind.success) return usage;
  const asked: Asked = { kind: kind.data, expert: false };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] ?? '';
    if (a === '--expert') asked.expert = true;
    else if (a === '--format' || a === '--out' || a === '--dir') {
      const value = rest[i + 1];
      if (value === undefined || value === '') return usage;
      i++;
      if (a === '--format') asked.format = value;
      else if (a === '--out') asked.out = value;
      else if (asked.kind === 'project') asked.dir = value;
      else return { ok: false, line: t(lang, 'cli.error.unknownOption', { option: a }) };
    } else if (a.startsWith('-')) return { ok: false, line: t(lang, 'cli.error.unknownOption', { option: a }) };
    else if (asked.kind !== 'project' && asked.arg === undefined) asked.arg = a;
    else return { ok: false, line: t(lang, 'cli.error.unknownOption', { option: a }) };
  }
  if (asked.kind !== 'project' && asked.arg === undefined) return usage;
  return { ok: true, asked };
}

export async function runReport(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  const parsed = parse(args, lang);
  if (!parsed.ok) {
    io.err(parsed.line);
    return 2;
  }
  const asked = parsed.asked;
  const allowed = REPORT_FORMATS_BY_KIND[asked.kind];
  const given = ReportFormat.safeParse(asked.format ?? allowed[0]);
  if (!given.success) {
    io.err(t(lang, 'cli.report.badFormat'));
    return 2;
  }
  const format = given.data;
  if (!allowed.includes(format)) {
    io.err(t(lang, 'cli.report.htmlOnly'));
    return 2;
  }
  if (asked.kind === 'day' && !(DAY.test(asked.arg ?? '') && isCalendarDay(asked.arg ?? ''))) {
    io.err(t(lang, 'cli.report.badDay'));
    return 2;
  }
  if (asked.out === undefined) {
    io.err(t(lang, 'cli.report.needOut'));
    return 2;
  }
  const out = path.resolve(asked.out);
  const shown = withoutControls(tilde(io, out));
  // Looked at before the engine is asked; the write below refuses an existing file again.
  if (fs.existsSync(out)) {
    io.err(t(lang, 'cli.report.exists', { file: shown }));
    return 1;
  }
  const ref = findEngine(homeOf(io));
  if (!ref) {
    io.err(t(lang, 'cli.status.notRunning', { app: brand.name, cli: brand.cli }));
    return 1;
  }
  const client = new EngineClient(ref);
  const req: ReportRequest = { kind: asked.kind, format, lang, ...(asked.expert ? { expert: true } : {}) };
  let projectId: string | undefined;
  let unknown: string;
  if (asked.kind === 'session') {
    const id = asked.arg ?? '';
    unknown = t(lang, 'cli.report.unknownSession', { id: withoutControls(id) });
    const s = await client.session(id);
    if (!s.ok) {
      io.err(s.status === 404 || s.status === 422 ? unknown : t(lang, 'cli.engine.noAnswer'));
      return 1;
    }
    projectId = s.data.projectId;
    req.sessionId = id;
  } else if (asked.kind === 'project') {
    const dir = path.resolve(asked.dir ?? process.cwd());
    unknown = t(lang, 'cli.report.unknownProject', { dir: withoutControls(tilde(io, dir)) });
    projectId = resolveProject(dir).id;
  } else {
    // A day is always a calendar day here, so the engine not finding the report is not the day's fault.
    unknown = t(lang, 'cli.report.notFound', { cli: brand.cli });
    req.day = asked.arg ?? '';
  }
  const reply = await client.report(req, projectId);
  if (!reply.ok) {
    if (reply.status === undefined) io.err(t(lang, 'cli.engine.noAnswer'));
    else if (reply.status === 404 || (reply.status === 422 && reply.detail === 'session')) io.err(unknown);
    else io.err(t(lang, 'cli.report.failed', { cli: brand.cli }));
    return 1;
  }
  try {
    fs.writeFileSync(out, reply.data.bytes, { flag: 'wx' });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    io.err(t(lang, code === 'EEXIST' ? 'cli.report.exists' : 'cli.report.writeFailed', { file: shown }));
    return 1;
  }
  io.out(t(lang, 'cli.report.written', { file: shown }));
  return 0;
}
