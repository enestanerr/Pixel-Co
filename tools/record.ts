// Recording tool (docs/19 §6). Only this tool reads raw recordings; the agent sees the
// `--scrub` and `--shape` outputs only. Guide for the person recording: tools/record.md.
//
//   node tools/record.ts [--port 47318] [--name ad]      receive and append raw bodies to fixtures/private/<ad>.jsonl
//   node tools/record.ts --statusline [--port 47318]      status line command: forwards stdin to the recorder
//   node tools/record.ts --settings [--with-token] [--port 47318]
//                                                         the env and hooks blocks to paste
//   node tools/record.ts --scrub <raw.jsonl> --out <file> clean copy: user, home, project names, e-mails, secrets
//   node tools/record.ts --shape <raw.jsonl>              field names and value types, no values
//   node tools/record.ts --compare <raw.jsonl> [--fixtures fixtures/claude-code/2.1.329]
//
// `--shape` and `--compare` work on the cleaned lines, so even a field name cannot carry a
// login, a project name or a secret.
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import path from 'node:path';
import { brand } from '@seyir/core';
import { bearer, generateToken, isJson, listen, localOnly, readBounded } from '@seyir/engine';
import { Hono } from 'hono';
import { root } from './lib.ts';
import {
  compareShapes,
  formatSettings,
  type RecordLine,
  recordingSettings,
  scrubContext,
  scrubLines,
  shapeLines,
  TOKEN_PLACEHOLDER,
} from './record-lib.ts';

export const PRIVATE_DIR = path.join(root, 'fixtures', 'private');
const TOKEN_FILE = path.join(PRIVATE_DIR, '.record-token');

const ENDPOINTS = [
  '/ingest/claude-code/hooks',
  '/ingest/claude-code/statusline',
  '/ingest/otlp/v1/logs',
  '/ingest/otlp/v1/metrics',
] as const;

/** A raw recording, cleaned in memory; nothing raw leaves this function. */
export function readCleaned(file: string, user = userInfo().username): RecordLine[] {
  const lines = readLines(file);
  return scrubLines(lines, scrubContext(lines, user));
}

export function readLines(file: string): RecordLine[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as RecordLine];
      } catch {
        return [];
      }
    });
}

/** The recorder's Hono app: same paths and answers as the engine, bodies appended to `out`. */
export function recorderApp(opts: { token: string; port: () => number; out: string; now: () => number }) {
  const app = new Hono();
  app.use('*', localOnly(opts.port));
  app.use('*', bearer(opts.token));
  for (const endpoint of ENDPOINTS) {
    app.post(endpoint, async (c) => {
      const body = await readBounded(c.req.raw.body);
      let parsed: unknown = body.head;
      if (isJson(c) && !body.truncated) {
        try {
          parsed = JSON.parse(body.head);
        } catch {
          // keep the text as it came
        }
      }
      const line: RecordLine = {
        ts: opts.now(),
        endpoint,
        ...(c.req.header('content-type') ? { contentType: c.req.header('content-type') } : {}),
        body: body.truncated ? { truncated: true, size: body.size } : parsed,
      };
      appendFileSync(opts.out, `${JSON.stringify(line)}\n`, { mode: 0o600 });
      return endpoint.includes('/otlp/') ? c.json({}, 200) : c.body(null, 204);
    });
  }
  return app;
}

function recordToken(): string {
  mkdirSync(PRIVATE_DIR, { recursive: true, mode: 0o700 });
  chmodSync(PRIVATE_DIR, 0o700);
  if (existsSync(TOKEN_FILE)) {
    const t = readFileSync(TOKEN_FILE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/.test(t)) {
      chmodSync(TOKEN_FILE, 0o600);
      return t;
    }
  }
  const t = generateToken();
  writeFileSync(TOKEN_FILE, t, { mode: 0o600 });
  chmodSync(TOKEN_FILE, 0o600);
  return t;
}

function fixtureLines(dir: string): RecordLine[] {
  const lines: RecordLine[] = [];
  const read = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as unknown;
  const hooks = path.join(dir, 'hooks');
  if (existsSync(hooks)) {
    for (const f of readdirSync(hooks)
      .filter((n) => n.endsWith('.json'))
      .sort()) {
      lines.push({ ts: 0, endpoint: '/ingest/claude-code/hooks', body: read(path.join(hooks, f)) });
    }
  }
  const logs = path.join(dir, 'otlp', 'logs.json');
  if (existsSync(logs)) lines.push({ ts: 0, endpoint: '/ingest/otlp/v1/logs', body: read(logs) });
  const status = path.join(dir, 'statusline', 'statusline.json');
  if (existsSync(status)) lines.push({ ts: 0, endpoint: '/ingest/claude-code/statusline', body: read(status) });
  return lines;
}

function arg(args: readonly string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main(args: readonly string[]): Promise<number> {
  const port = Number(arg(args, '--port') ?? brand.defaultPort);

  if (args.includes('--statusline')) {
    // Status line command: pass stdin on, print a short line, never fail the status line.
    const chunks: Buffer[] = [];
    for await (const c of process.stdin) chunks.push(c as Buffer);
    const token = existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, 'utf8').trim() : '';
    try {
      await fetch(`http://127.0.0.1:${port}/ingest/claude-code/statusline`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: Buffer.concat(chunks),
        signal: AbortSignal.timeout(150),
      });
    } catch {
      // the recorder is not running: the status line still prints
    }
    process.stdout.write('rec\n');
    return 0;
  }

  if (args.includes('--settings')) {
    // With --with-token the recording token replaces the placeholder; meant for `| Set-Clipboard`.
    let text = formatSettings(recordingSettings(port, brand.envPrefix));
    if (args.includes('--with-token')) text = text.replaceAll(TOKEN_PLACEHOLDER, recordToken());
    process.stdout.write(`${text}\n`);
    return 0;
  }

  const scrub = arg(args, '--scrub');
  if (scrub) {
    const out = arg(args, '--out');
    if (!out) {
      process.stderr.write('--scrub needs --out <file>\n');
      return 2;
    }
    const cleaned = readCleaned(scrub);
    writeFileSync(out, `${cleaned.map((l) => JSON.stringify(l)).join('\n')}\n`, { mode: 0o600 });
    process.stdout.write(`${cleaned.length} lines written to ${out}\n`);
    return 0;
  }

  const shape = arg(args, '--shape');
  if (shape) {
    process.stdout.write(`${JSON.stringify(shapeLines(readCleaned(shape)), null, 2)}\n`);
    return 0;
  }

  const compare = arg(args, '--compare');
  if (compare) {
    const fixtures = arg(args, '--fixtures') ?? path.join(root, 'fixtures', 'claude-code', '2.1.329');
    const diff = compareShapes(shapeLines(readCleaned(compare)), shapeLines(fixtureLines(fixtures)));
    process.stdout.write(`${JSON.stringify(diff, null, 2)}\n`);
    return 0;
  }

  const name = arg(args, '--name') ?? 'recording';
  if (!/^[a-z0-9-]+$/.test(name)) {
    process.stderr.write('--name: lowercase letters, digits and dashes only\n');
    return 2;
  }
  const token = recordToken();
  const out = path.join(PRIVATE_DIR, `${name}.jsonl`);
  const app = recorderApp({ token, port: () => port, out, now: () => Date.now() });
  const server = await listen(app.fetch, port);
  process.stdout.write(`recording on http://127.0.0.1:${server.port} -> ${path.relative(root, out)}\n`);
  process.stdout.write(`token: ${path.relative(root, TOKEN_FILE)} (paste it where tools/record.md says)\n`);
  process.stdout.write('stop with Ctrl+C\n');
  await new Promise<void>((resolve) => process.once('SIGINT', () => resolve()));
  await server.close();
  return 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
