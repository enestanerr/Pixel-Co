// group: GUV-SIR
// Reports and secrets (docs/15 §5, docs/20, decision 0031 item 16). Keys, tokens and `.env` values planted
// in every text a report can show (events, findings, plan steps, a checkpoint's label and page, the
// project's name), some split by invisible or direction characters, never reach a report in any kind,
// format or voice: core filters each text once more, as if nothing had filtered it before. HTML stays one
// inert file (no script, no handler, no address but its own images) against `<script>`, `"><img onerror>`,
// `javascript:` and bidi text; Markdown escapes what would make a link, an image or HTML. The simple voice
// names no folder, no command and leaves the request out. Then the same through the intake and the routes.
import { claudeCodeDisplayName } from '@seyir/adapters';
import {
  dayReport,
  Finding,
  type Lang,
  ProjectPlanReport,
  projectReport,
  REPORT_FILE_NAME,
  REPORT_FORMATS_BY_KIND,
  REPORT_HTML_CSP,
  type RenderedReport,
  type ReportDoc,
  type ReportFormat,
  reduceSession,
  renderReport,
  SCORE_CATEGORIES,
  Scorecard,
  SeyirEvent,
  sessionReport,
} from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { projectReportsPath, REPORTS_PATH } from '../src/server/reports.ts';
import { reportRig } from './report-rig.ts';

// --- what is planted ---------------------------------------------------------------------------------

const ANTHROPIC = 'sk-ant-api03-Q7xR2mL9vB4nT8kW1zY6cD3fG5hJ0';
/** The same key with a zero-width space inside: it is one key once the invisible character is gone. */
const ANTHROPIC_SPLIT = 'sk-ant-api03-Q7xR\u200b2mL9vB4nT8kW1zY6cD3fG5hJ0';
const OPENAI = 'sk-proj-Hb7Kd9Lm2Np4Qr6St8Uv0Wx';
const GITHUB = 'ghp_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
const GITHUB_SPLIT = 'gh\u200dp_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
const AWS_BIDI = 'AKIA\u202eIOSFODNN7EXAMPLE';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
const ENV_DB = 'hunter2-Zq9x7w';
const ENV_API = 's3cr3t-v4lue-0042';
const BEARER = 'abcdefghijklmnop1234567890QRST';
const URL_PASS = 'Pa55w0rd-xyz';

/** Pieces of the planted values that would show a leak, split forms included. */
const LEAKS = [
  'Q7xR2mL9vB4nT8kW1zY6',
  '2mL9vB4nT8kW1zY6cD3fG5hJ0',
  'Hb7Kd9Lm2Np4Qr6St8Uv0Wx',
  'a1B2c3D4e5F6g7H8i9J0',
  'IOSFODNN7EXAMPLE',
  'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
  'dozjgNryP4J3jVmNHl0w5N',
  ENV_DB,
  ENV_API,
  BEARER,
  URL_PASS,
];

const XSS_SCRIPT = '<script>alert(1)</script>';
const XSS_IMG = '"><img src=x onerror=alert(1)>';
const XSS_LINK = '[click](javascript:alert(1)) ![x](https://evil.example/p.png) javascript:alert(document.cookie)';
const BIDI = '\u202egnp.exe \u2066x\u2069 \u200fy';

/** Words the simple voice never shows: folders, commands, the request, the session's id. */
const EXPERT_ONLY = [
  '/home/dev',
  'home/dev',
  'src/',
  'curl',
  'psql',
  'pytest',
  'rm -rf',
  '--password',
  'PROMPTMARK',
  'SECRETID',
];

// --- what is checked ---------------------------------------------------------------------------------

const ALLOWED_TAGS = new Set([
  'html',
  'head',
  'meta',
  'title',
  'style',
  'body',
  'main',
  'h1',
  'h2',
  'h3',
  'p',
  'ul',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'figure',
  'img',
  'figcaption',
]);
const TAG = /<\/?([A-Za-z][A-Za-z0-9]*)([^<>]*)>/g;
const HIDDEN = /[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
/** A C0 control but the line end, DEL, or a C1 control. */
const hasControl = (text: string): boolean =>
  [...text].some((ch) => {
    const c = ch.codePointAt(0) ?? 0;
    return (c < 0x20 && c !== 0x0a) || (c >= 0x7f && c <= 0x9f);
  });

/** The text as a reader sees it: Markdown's escapes and HTML's entities undone. */
function seen(text: string): string {
  return text
    .replace(/\\(.)/g, '$1')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

function checkHtml(html: string): void {
  expect(html.startsWith('<!doctype html>\n')).toBe(true);
  expect(html.split(`<meta http-equiv="Content-Security-Policy" content="${REPORT_HTML_CSP}">`)).toHaveLength(2);
  expect(html.toLowerCase()).not.toContain('<script');
  for (const m of html.matchAll(TAG)) {
    const [, name = '', attrs = ''] = m;
    expect(ALLOWED_TAGS.has(name.toLowerCase()), name).toBe(true);
    // Attributes are names with double-quoted values that hold no quote or angle bracket of their own.
    expect(attrs, m[0]).toMatch(/^(\s+[a-z-]+(="[^"<>]*")?)*$/i);
    const names = attrs.replace(/="[^"]*"/g, '');
    expect(names, m[0]).not.toMatch(/\bon[a-z]+/i);
    expect(names.toLowerCase(), m[0]).not.toContain('href');
    for (const [, value = ''] of attrs.matchAll(/\b(?:src|content|lang|class|width|scope|name|charset)="([^"]*)"/g)) {
      expect(value.toLowerCase(), m[0]).not.toContain('javascript:');
    }
    if (/\bsrc=/.test(attrs)) {
      expect(name).toBe('img');
      expect(attrs).toMatch(/^ src="data:image\/png;base64,[A-Za-z0-9+/=]+" /);
    }
  }
  // Every other angle bracket is text, and text is escaped.
  const rest = html.replace('<!doctype html>', '').replace(TAG, '');
  expect(rest).not.toMatch(/[<>]/);
}

function checkMarkdown(md: string): void {
  expect(md).not.toMatch(/(^|[^\\])[<>&]/m);
  expect(md).not.toMatch(/(^|[^\\])\]\(/m);
  expect(md).not.toMatch(/(^|[^\\])!\\?\[/m);
  expect(md).not.toMatch(/(^|[^\\]):\/\//m);
}

function check(r: RenderedReport, format: ReportFormat, expert: boolean, where: string): void {
  expect(r.fileName, where).toMatch(REPORT_FILE_NAME);
  const plain = seen(r.text);
  for (const leak of LEAKS) {
    expect(r.text.includes(leak), `${where}: ${leak}`).toBe(false);
    expect(plain.includes(leak), `${where}: ${leak} (as read)`).toBe(false);
  }
  expect(HIDDEN.test(r.text), `${where}: an invisible or direction character`).toBe(false);
  expect(hasControl(r.text), `${where}: a control character`).toBe(false);
  if (format === 'html') checkHtml(r.text);
  else checkMarkdown(r.text);
  if (!expert) for (const word of EXPERT_ONLY) expect(plain.includes(word), `${where}: ${word}`).toBe(false);
}

// --- the core builders, fed text nothing filtered --------------------------------------------------------

const SESSION = 'sess-SECRETID-42';
const T0 = Date.UTC(2026, 10, 20, 9, 0);
const NOW = Date.UTC(2026, 10, 21, 8, 0);
const TZ = 180;
const PROJECT = { id: 'p-1', name: `shop${XSS_SCRIPT}`, root: '/home/dev/shop' };

let seq = 0;
const ev = (kind: string, ts: number, fields: Record<string, unknown>): SeyirEvent =>
  SeyirEvent.parse({
    id: `E${String(++seq).padStart(4, '0')}`,
    ts,
    sessionId: SESSION,
    agent: 'claude-code',
    channel: 'hook',
    kind,
    ...fields,
  });

function rawEvents(): SeyirEvent[] {
  const at = (s: number) => T0 + s * 1000;
  return [
    ev('session.started', at(0), { source: 'startup', cwd: '/home/dev/shop', title: `API_KEY=${ENV_API}` }),
    ev('prompt.submitted', at(2), {
      length: 120,
      preview: `PROMPTMARK deploy with ${ANTHROPIC_SPLIT} ${XSS_IMG} ${BIDI}`,
    }),
    ev('tool.started', at(4), {
      toolUseId: 't1',
      tool: 'Bash',
      category: 'web',
      shell: true,
      target: `curl -H "Authorization: Bearer ${BEARER}" https://api.example.com/x?key=${OPENAI}`,
    }),
    ev('tool.finished', at(5), {
      toolUseId: 't1',
      tool: 'Bash',
      ok: false,
      errorPreview: `psql postgres://admin:${URL_PASS}@db.internal:5432/app failed: DATABASE_PASSWORD=${ENV_DB}`,
    }),
    ev('tool.started', at(6), {
      toolUseId: 't2',
      tool: 'Edit',
      category: 'edit',
      target: `/home/dev/shop/src/${XSS_IMG}.py`,
      paths: [`/home/dev/shop/src/${XSS_IMG}.py`],
    }),
    ev('tool.finished', at(7), { toolUseId: 't2', tool: 'Edit', ok: true }),
    ev('tool.started', at(8), {
      toolUseId: 't3',
      tool: 'Write',
      category: 'create',
      target: '/home/dev/shop/.env',
      paths: ['/home/dev/shop/.env'],
    }),
    ev('tool.finished', at(9), { toolUseId: 't3', tool: 'Write', ok: true }),
    ev('tool.started', at(10), {
      toolUseId: 't4',
      tool: 'Bash',
      category: 'test',
      shell: true,
      target: `pytest tests --token=${GITHUB} ${XSS_SCRIPT}`,
    }),
    ev('tool.finished', at(12), {
      toolUseId: 't4',
      tool: 'Bash',
      ok: true,
      testSummary: { passed: 2, failed: 0, total: 2 },
    }),
    ev('notification', at(13), { type: 'permission_prompt', message: `${XSS_LINK} ${JWT}` }),
    ev('note.logged', at(14), { level: 'risk', text: `${XSS_SCRIPT} ${OPENAI} ${BIDI}` }),
    ev('task.created', at(15), { taskId: 'k1', subject: `${GITHUB_SPLIT} ${XSS_IMG}` }),
    ev('guard.blocked', at(16), {
      rule: 'E-01',
      tool: 'Bash',
      target: `rm -rf / --password=${ENV_DB}`,
      decision: 'deny',
    }),
    ev('usage.request', at(17), {
      model: `opus${XSS_IMG}`,
      inputTokens: 1000,
      outputTokens: 200,
      cacheWriteTokens: 50,
      costUsd: 0.02,
    }),
    ev('turn.completed', at(18), { lastMessagePreview: `Done ${BIDI} ${XSS_LINK} ${AWS_BIDI}` }),
    ev('session.ended', at(30), { reason: 'other' }),
  ];
}

const findings = (): Finding[] => [
  Finding.parse({
    id: 'G-02:0000000000000001',
    rule: 'G-02',
    kind: 'risk',
    severity: 'high',
    confidence: 'certain',
    title: 'finding.G-02.risk.title',
    why: 'finding.G-02.risk.why',
    params: { path: `/home/dev/shop/${XSS_IMG}.env` },
    evidence: [{ path: '/home/dev/shop/.env', line: 1, excerpt: `API_KEY=${ENV_API}` }],
    nodes: [],
    state: 'open',
    firstSeen: T0 + 20_000,
    lastSeen: T0 + 20_000,
  }),
  Finding.parse({
    id: 'G-04:0000000000000002',
    rule: 'G-04',
    kind: 'risk',
    severity: 'medium',
    confidence: 'likely',
    title: 'finding.G-04.risk.title',
    why: 'finding.G-04.risk.why',
    params: { endpoint: `POST /api/${XSS_SCRIPT} ${ANTHROPIC}`, count: 1 },
    evidence: [{ path: `/home/dev/shop/src/${XSS_SCRIPT}.py`, line: 3, excerpt: 'x' }],
    nodes: [],
    state: 'resolved',
    firstSeen: T0 - 86_400_000,
    lastSeen: T0,
    resolved: { at: T0 + 25_000, sessionId: SESSION },
  }),
  Finding.parse({
    id: 'G-09:0000000000000003',
    rule: 'G-09',
    kind: 'gap',
    severity: 'low',
    confidence: 'unsure',
    title: `finding.unknown ${XSS_SCRIPT}`,
    why: 'x',
    params: { names: `${GITHUB_SPLIT}, ${XSS_SCRIPT}`, count: 2 },
    evidence: [],
    nodes: [],
    state: 'open',
    firstSeen: T0 + 21_000,
    lastSeen: T0 + 21_000,
  }),
];

const plan = (): ProjectPlanReport =>
  ProjectPlanReport.parse({
    projectId: PROJECT.id,
    plan: {
      source: 'mcp',
      others: [],
      steps: [
        {
          id: 's1',
          title: `Ship ${XSS_SCRIPT} with ${ANTHROPIC_SPLIT}`,
          status: 'done',
          weight: 1,
          doneAt: T0 + 10_000,
        },
        { id: 's2', title: `Rotate DATABASE_PASSWORD=${ENV_DB} ${XSS_LINK}`, status: 'active', weight: 1 },
        { id: 's3', title: `${BIDI} /home/dev/shop/src/x.py`, status: 'pending', weight: 2, activeMs: 60_000 },
      ],
      tracked: true,
      updatedAt: T0,
    },
    progress: 0.25,
    forecast: { ok: false, reason: 'too-early' },
    at: T0,
  });

const scorecard = (): Scorecard =>
  Scorecard.parse({
    projectId: PROJECT.id,
    at: T0,
    categories: SCORE_CATEGORIES.map((id, i) => ({ id, score: i === 0 ? null : 40 + i, criteria: [] })),
    weakest: ['T', 'G'],
    history: [],
  });

/** A PNG's signature and a few bytes; and bytes that only claim to be one. */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const NOT_PNG = new TextEncoder().encode(`<svg onload=alert(1)>${ANTHROPIC}`);

function docs(lang: Lang, expert: boolean): ReportDoc[] {
  const events = rawEvents();
  const summary = { ...reduceSession(events, NOW), projectId: PROJECT.id, cwd: '/home/dev/shop' };
  const base = { lang, expert, now: NOW, tzOffsetMinutes: TZ };
  return [
    sessionReport({
      ...base,
      project: PROJECT,
      agentName: claudeCodeDisplayName,
      session: summary,
      events,
      diff: {
        base: 'head',
        files: [
          { path: `/home/dev/shop/src/${XSS_IMG}.py`, added: 3, removed: 1 },
          { path: '/home/dev/shop/.env', added: 1, removed: 0 },
        ],
      },
      findings: findings(),
    }),
    dayReport({
      ...base,
      day: '2026-11-20',
      from: Date.UTC(2026, 10, 19, 21, 0),
      to: Date.UTC(2026, 10, 20, 21, 0),
      sessions: [{ summary }],
      projects: [
        {
          ...PROJECT,
          plan: plan(),
          scores: [
            { at: T0 - 86_400_000, scores: [null, 40, 40, 40, 40, 40, 40, 40] },
            { at: T0 + 20_000, scores: [null, 41, 42, 43, 44, 45, 46, 47] },
          ],
        },
      ],
      usage: [
        {
          sessionId: SESSION,
          projectId: PROJECT.id,
          inputTokens: 1000,
          outputTokens: 200,
          cacheReadTokens: 0,
          cacheCreationTokens: 50,
          costUsd: 0.02,
        },
      ],
    }),
    projectReport({
      ...base,
      project: PROJECT,
      plan: plan(),
      scorecard: scorecard(),
      findings: findings(),
      checked: true,
      checkpoint: {
        checkpoint: { label: `before deploy ${JWT} ${XSS_SCRIPT} ${BIDI}`, ts: T0 + 29_000 },
        shots: [
          { page: `/orders?token=${GITHUB}&q=${XSS_IMG}`, width: 1280, png: PNG },
          { page: '/', width: 390, png: NOT_PNG },
        ],
      },
    }),
  ];
}

describe('[GUV-SIR] no planted secret reaches a report, and its HTML stays inert', () => {
  for (const lang of ['tr', 'en'] as const) {
    for (const expert of [false, true]) {
      it(`every kind and format, ${lang}, ${expert ? 'expert' : 'simple'} voice`, () => {
        for (const doc of docs(lang, expert)) {
          for (const format of REPORT_FORMATS_BY_KIND[doc.kind]) {
            const r = renderReport(doc, format);
            check(r, format, expert, `${doc.kind}.${format}`);
          }
        }
      });
    }
  }

  it('the expert voice does show the request and the commands, filtered', () => {
    const [session] = docs('en', true);
    if (!session) throw new Error('no session report');
    const md = seen(renderReport(session, 'md').text);
    expect(md).toContain('PROMPTMARK deploy with');
    expect(md).toContain('curl -H');
    expect(md).toContain('pytest tests --token=');
    expect(md).toContain('/home/dev/shop');
    expect(md).toContain(SESSION);
    // The diff against the last commit gives the line counts, by layer; code comes last.
    expect(md).toContain('| Layer | Files | Lines added | Lines removed | Paths |');
    expect(md).toContain('| Secrets | 1 | 1 | 0 | .env |');
    expect(md).toContain('| Other code | 1 | 3 | 1 | src/"><img src=x onerror=alert(1)>.py |');
    expect(md).toContain('Line counts compare the last git record with the file on disk.');
  });

  it('only a real PNG is embedded, and the screenshots are inline', () => {
    const project = docs('en', false)[2];
    if (!project) throw new Error('no project report');
    const html = renderReport(project, 'html').text;
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).toContain('src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="');
    expect(html).not.toContain('svg');
  });

  it('past the size limit the screenshots go first, with a note', () => {
    const project = docs('en', false)[2];
    if (!project) throw new Error('no project report');
    const full = renderReport(project, 'html');
    const tight = renderReport(project, 'html', full.bytes + 1024 - 10);
    expect(tight.droppedImages).toBe(1);
    expect(tight.cut).toBe(false);
    expect(tight.text).not.toContain('<img ');
    expect(tight.text).toContain('One screenshot was left out to keep the report under its size limit.');
    expect(tight.bytes).toBeLessThan(full.bytes);
  });
});

// --- through the intake and the routes -------------------------------------------------------------------

const HOOK_SESSION = 'b1c2d3e4-5f60-4a5b-8c6d-0000000000aa';

describe('[GUV-SIR] a session with planted secrets, reported through the routes', () => {
  it('no key, token or .env value in any report the routes answer', async () => {
    const start = Date.UTC(2026, 10, 20, 9, 0);
    const rig = reportRig({
      start,
      tz: TZ,
      service: { plans: { report: () => plan() } },
    });
    const base = { session_id: HOOK_SESSION, cwd: '/home/dev/shop', transcript_path: '/home/dev/t.jsonl' };
    const at = (s: number) => start + s * 1000;
    const bodies: Array<[number, Record<string, unknown>]> = [
      [at(0), { ...base, hook_event_name: 'SessionStart', source: 'startup' }],
      [
        at(1),
        { ...base, hook_event_name: 'UserPromptSubmit', prompt: `PROMPTMARK ${ANTHROPIC_SPLIT} ${XSS_IMG} ${BIDI}` },
      ],
      [
        at(2),
        {
          ...base,
          hook_event_name: 'PreToolUse',
          tool_name: 'Bash',
          tool_input: { command: `curl -H "Authorization: Bearer ${BEARER}" https://x.example/?k=${OPENAI}` },
          tool_use_id: 'tu1',
        },
      ],
      [
        at(3),
        {
          ...base,
          hook_event_name: 'PostToolUse',
          tool_name: 'Bash',
          tool_input: { command: 'curl https://x.example/' },
          tool_response: { stdout: `DATABASE_PASSWORD=${ENV_DB}`, stderr: `API_KEY=${ENV_API}`, interrupted: false },
          tool_use_id: 'tu1',
        },
      ],
      [
        at(4),
        {
          ...base,
          hook_event_name: 'PreToolUse',
          tool_name: 'Write',
          tool_input: { file_path: '/home/dev/shop/.env', content: `API_KEY=${ENV_API}\nTOKEN=${GITHUB}\n` },
          tool_use_id: 'tu2',
        },
      ],
      [
        at(5),
        {
          ...base,
          hook_event_name: 'Notification',
          message: `${XSS_LINK} ${JWT} ${AWS_BIDI}`,
          notification_type: 'permission_prompt',
        },
      ],
      [at(6), { ...base, hook_event_name: 'Stop', last_assistant_message: `${XSS_SCRIPT} ${GITHUB_SPLIT}` }],
      [at(9), { ...base, hook_event_name: 'SessionEnd', reason: 'other' }],
    ];
    for (const [ts, body] of bodies) expect([200, 204]).toContain(await rig.hook(body, ts));
    rig.clock.set(NOW);
    const s = rig.tracker.summary(HOOK_SESSION);
    if (!s) throw new Error('the session was not kept');
    const projectId = s.projectId;
    for (const lang of ['tr', 'en'] as const) {
      for (const expert of [false, true]) {
        const asks: Array<[string, Record<string, unknown>, ReportFormat]> = [
          ...(['md', 'html'] as const).map((format): [string, Record<string, unknown>, ReportFormat] => [
            projectReportsPath(projectId),
            { kind: 'session', sessionId: HOOK_SESSION, format },
            format,
          ]),
          ...(['md', 'html'] as const).map((format): [string, Record<string, unknown>, ReportFormat] => [
            REPORTS_PATH,
            { kind: 'day', day: '2026-11-20', format },
            format,
          ]),
          [projectReportsPath(projectId), { kind: 'project', format: 'html' }, 'html'],
        ];
        for (const [route, ask, format] of asks) {
          const res = await rig.post(route, { ...ask, lang, expert });
          const where = `${String(ask.kind)}.${format}.${lang}.${expert}`;
          expect(res.status, where).toBe(200);
          const text = await res.text();
          const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? '';
          check(
            { fileName: name, contentType: '', text, bytes: 0, droppedImages: 0, cut: false },
            format,
            expert,
            where,
          );
        }
      }
    }
  });
});
