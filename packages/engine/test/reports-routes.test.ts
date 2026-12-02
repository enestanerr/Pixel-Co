// group: ENT-API
// The report routes (docs/18 §6, decision 0031 item 16): `POST /api/v1/projects/:id/reports` (session,
// project) and `POST /api/v1/reports` (day). The answer is the file itself, with its type, a file name to
// save it by, never sniffed and never kept; the engine writes nothing. A missing or unknown session, a
// missing day and a format the kind does not have are 422 naming the field; an unknown project is 404.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brand, parseReplay, REPORT_CONTENT_TYPES, REPORT_FILE_NAME, REPORT_HTML_CSP } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { isCalendarDay, projectReportsPath, REPORTS_PATH } from '../src/server/reports.ts';
import { RIG_PORT, reportRig } from './report-rig.ts';

const FLOW = fileURLToPath(new URL('../../../fixtures/replays/ozellik-ekleme.jsonl', import.meta.url));
const SESSION = '7d1e2f30-0001-4a5b-8c6d-000000000001';
const NOW = Date.UTC(2026, 10, 22, 9, 30);

async function played(service: Parameters<typeof reportRig>[0]['service'] = {}) {
  const parsed = parseReplay(fs.readFileSync(FLOW, 'utf8'));
  const rig = reportRig({ start: parsed.lines[0]?.ts ?? 0, tz: 180, service });
  expect(await rig.play(parsed.lines)).toBe(0);
  rig.clock.set(NOW);
  const projectId = rig.tracker.summary(SESSION)?.projectId ?? '';
  return { rig, projectId };
}

async function problem(res: Response): Promise<{ status: number; code?: string; detail?: string }> {
  const body = (await res.json()) as { code?: string; detail?: string };
  return {
    status: res.status,
    ...(body.code ? { code: body.code } : {}),
    ...(body.detail ? { detail: body.detail } : {}),
  };
}

describe('[ENT-API] report routes answer the file', () => {
  it('a session report: its type, a file name, no sniffing, no keeping', async () => {
    const { rig, projectId } = await played();
    const res = await rig.post(projectReportsPath(projectId), { kind: 'session', format: 'md', sessionId: SESSION });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(REPORT_CONTENT_TYPES.md);
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${brand.cli}-session-2026-11-20-7d1e2f30-000.md"`,
    );
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(res.headers.get('content-length')).toBe(String(bytes.byteLength));
    expect(new TextDecoder().decode(bytes).startsWith('# ')).toBe(true);
  });

  it('an HTML report carries the report policy as a header too', async () => {
    const { rig, projectId } = await played();
    const res = await rig.post(projectReportsPath(projectId), {
      kind: 'session',
      format: 'html',
      sessionId: SESSION,
      lang: 'en',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(REPORT_CONTENT_TYPES.html);
    expect(res.headers.get('content-security-policy')).toBe(REPORT_HTML_CSP);
    const html = await res.text();
    expect(html).toContain('<html lang="en">');
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${REPORT_HTML_CSP}">`);
  });

  it('a project report is HTML, named after the project and the day', async () => {
    const { rig, projectId } = await played();
    const res = await rig.post(projectReportsPath(projectId), { kind: 'project', format: 'html', lang: 'tr' });
    expect(res.status).toBe(200);
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? '';
    expect(name).toBe(`${brand.cli}-project-shop-2026-11-22.html`);
    expect(name).toMatch(REPORT_FILE_NAME);
    const html = await res.text();
    expect(html).toContain('<h1>Proje durumu · shop</h1>');
    // No plan service, no findings service, no shots here: each part says so.
    expect(html).toContain('<h2>Karne</h2>\n<p>Karne henüz çıkmadı.</p>');
    expect(html).toContain('<p>Proje henüz denetlenmedi.</p>');
    expect(html).toContain('<p>Ekran görüntüsü olan bir kontrol noktası yok.</p>');
  });

  it('a day report needs no project and counts that day only', async () => {
    const { rig } = await played();
    const res = await rig.post(REPORTS_PATH, { kind: 'day', format: 'md', day: '2026-11-20', lang: 'en' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="${brand.cli}-day-2026-11-20.md"`);
    const md = await res.text();
    expect(md.startsWith('# Day report · 2026-11-20\n')).toBe(true);
    // The one session, at 15:00 local, in the shop project, with its tokens (cache reads not counted).
    expect(md).toContain('| 15:00 | shop |');
    expect(md).toContain('8,510');
    const other = await rig.post(REPORTS_PATH, { kind: 'day', format: 'md', day: '2026-11-21', lang: 'en' });
    expect(other.status).toBe(200);
    const empty = await other.text();
    expect(empty).toContain('No session was recorded on this day.');
    expect(empty).not.toContain('shop');
  });

  it('422 for a missing or unknown session, a missing day, a format the kind lacks, a wrong kind', async () => {
    const { rig, projectId } = await played();
    const route = projectReportsPath(projectId);
    const cases: Array<[string, unknown, number, string]> = [
      [route, { kind: 'session', format: 'md' }, 422, 'session'],
      [route, { kind: 'session', format: 'md', sessionId: 'no-such-session' }, 422, 'session'],
      [route, { kind: 'project', format: 'md' }, 422, 'format'],
      [route, { kind: 'day', format: 'md', day: '2026-11-20' }, 422, 'kind'],
      [REPORTS_PATH, { kind: 'day', format: 'md' }, 422, 'day'],
      [REPORTS_PATH, { kind: 'day', format: 'md', day: '2026-02-30' }, 422, 'day'],
      [REPORTS_PATH, { kind: 'session', format: 'md', sessionId: SESSION }, 422, 'kind'],
    ];
    for (const [path, body, status, detail] of cases) {
      const got = await problem(await rig.post(path, body));
      expect(got, JSON.stringify(body)).toEqual({ status, code: 'invalid-request', detail });
    }
    // A body the contract does not know: the schema names the field.
    const extra = await rig.post(route, { kind: 'project', format: 'html', path: '/etc/passwd' });
    expect(extra.status).toBe(422);
    const badDay = await rig.post(REPORTS_PATH, { kind: 'day', format: 'md', day: '20-11-2026' });
    expect(badDay.status).toBe(422);
  });

  it('a session of another project is not one of this project', async () => {
    const { rig, projectId } = await played();
    await rig.hook(
      { session_id: 'other-1', cwd: '/Users/demo/blog', hook_event_name: 'SessionStart', source: 'startup' },
      NOW,
    );
    const other = rig.tracker.summary('other-1')?.projectId ?? '';
    expect(other).not.toBe(projectId);
    const got = await problem(
      await rig.post(projectReportsPath(other), { kind: 'session', format: 'md', sessionId: SESSION }),
    );
    expect(got).toEqual({ status: 422, code: 'invalid-request', detail: 'session' });
  });

  it('404 for an unknown project, whatever the kind', async () => {
    const { rig } = await played();
    for (const body of [
      { kind: 'project', format: 'html' },
      { kind: 'session', format: 'md', sessionId: SESSION },
      { kind: 'session', format: 'md' },
    ]) {
      const got = await problem(await rig.post(projectReportsPath('0123456789abcdef'), body));
      expect(got.status, JSON.stringify(body)).toBe(404);
      expect(got.code).toBe('not-found');
    }
  });

  it('every report route needs the token and the engine’s own address', async () => {
    const { rig, projectId } = await played();
    const noToken = await rig.request('POST', REPORTS_PATH, {
      body: JSON.stringify({ kind: 'day', format: 'md', day: '2026-11-20' }),
      headers: { 'content-type': 'application/json', authorization: 'Bearer wrong' },
    });
    expect(noToken.status).toBe(401);
    const foreign = await rig.request('POST', projectReportsPath(projectId), {
      body: JSON.stringify({ kind: 'project', format: 'html' }),
      headers: { 'content-type': 'application/json', origin: 'https://evil.example', host: `127.0.0.1:${RIG_PORT}` },
    });
    expect(foreign.status).toBe(403);
    const get = await rig.request('GET', REPORTS_PATH);
    expect(get.status).toBe(404);
  });

  it('the day as written must exist on the calendar', () => {
    expect(isCalendarDay('2026-11-20')).toBe(true);
    expect(isCalendarDay('2028-02-29')).toBe(true);
    expect(isCalendarDay('2026-02-29')).toBe(false);
    expect(isCalendarDay('2026-13-01')).toBe(false);
  });

  it('the screenshots come from the newest checkpoint that has them, at most six, read through the shots book', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const read: string[] = [];
    const items = [390, 820, 1280, 390, 820, 1280, 390, 1280].map((width, i) => ({
      page: `/p${i}`,
      width: width as 390 | 820 | 1280,
      height: 600,
      name: `p${i}-${width}.png`,
      bytes: png.byteLength,
    }));
    const { rig, projectId } = await played({
      shots: {
        state: (_p, cid) =>
          cid === 'cp-new' ? { state: 'none', items: [] } : { state: 'done', items: cid === 'cp-mid' ? items : [] },
        file: (_p, cid, name) => `${cid}/${name}`,
      },
      readFile: (file) => {
        read.push(file);
        return png;
      },
    });
    const base = { projectId, by: 'person' as const, missing: [] };
    rig.store.addCheckpoint({ ...base, id: 'cp-old', ts: NOW - 3000, label: 'old' });
    rig.store.addCheckpoint({ ...base, id: 'cp-mid', ts: NOW - 2000, label: 'mid' });
    rig.store.addCheckpoint({ ...base, id: 'cp-new', ts: NOW - 1000, label: 'new' });
    const res = await rig.post(projectReportsPath(projectId), { kind: 'project', format: 'html', lang: 'en' });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html.match(/<img /g)).toHaveLength(6);
    // The desktop width first, then the phone, then the tablet; in the checkpoint's order within one width.
    expect(read).toEqual([
      'cp-mid/p2-1280.png',
      'cp-mid/p5-1280.png',
      'cp-mid/p7-1280.png',
      'cp-mid/p0-390.png',
      'cp-mid/p3-390.png',
      'cp-mid/p6-390.png',
    ]);
    expect(html).toContain('<p>mid · 2026-11-22 12:29</p>');
  });
});
