// The preview bench's sample for the browser tests (docs/14, decision 0030): a small Vite project in a
// temporary folder whose `dev` script runs the repository's own Vite on a free port, and a checkpoint
// taken from the timeline; and real PNG screenshots, as a project's tests leave them (decision 0045).
// The browser's and the desktop app's preview tests share it.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { t } from '@seyir/core';
import { repoRoot } from './engine.ts';
import { expect } from './fixtures.ts';
import { tempDir, writeTree } from './repo.ts';

/** The Vite installed for the Workshop; the sample runs it by its absolute path. */
export const VITE_BIN = path.join(repoRoot, 'apps', 'web', 'node_modules', 'vite', 'bin', 'vite.js');
/**
 * A port nobody listens on now, found by a child process that listens on port 0 and lets go: the
 * spec itself opens no socket.
 */
export function freePort(): number {
  const script =
    "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}

export function html(title: string, extra = ''): string {
  return `<!doctype html>
<html lang="tr">
  <head><meta charset="utf-8"><title>Ornek</title><link rel="stylesheet" href="/style.css"></head>
  <body><h1 id="title">${title}</h1>${extra}</body>
</html>
`;
}

/**
 * The sample project: a page, a style sheet and the dev script on `port`. With `headers`, a Vite config
 * sends them with every answer (`X-Frame-Options: DENY` makes a page that refuses frames). `extra` is
 * added to the page's body.
 */
export function writeSample(port: number, headers?: Record<string, string>, extra = ''): string {
  const root = path.join(tempDir('e2e-onizleme'), 'onizleme-vite');
  writeTree(root, {
    'package.json': `${JSON.stringify(
      {
        name: 'onizleme-vite',
        private: true,
        type: 'module',
        // Vite's own default host, `localhost`, is ::1 alone on some machines; the bench finds both
        // (decision 0030 item 5), but the sample names 127.0.0.1 so the frame's origin is known here.
        scripts: { dev: `node "${VITE_BIN}" --host 127.0.0.1 --port ${port} --strictPort` },
        devDependencies: { vite: '8.3.8' },
      },
      null,
      2,
    )}\n`,
    'index.html': html('İlk sürüm', extra),
    'style.css': 'body { margin: 0; font-family: sans-serif; background: #ffffff; }\nh1 { color: #222222; }\n',
    ...(headers === undefined
      ? {}
      : { 'vite.config.js': `export default { server: { headers: ${JSON.stringify(headers)} } };\n` }),
  });
  return root;
}

/**
 * A listener on another port of 127.0.0.1, in a child process (the spec opens no socket), that counts
 * the requests it gets: what a page asks of an origin other than its own. `hits()` reads the count.
 */
export async function outsideCounter(): Promise<{ url: string; hits: () => number; stop: () => void }> {
  const port = freePort();
  const file = path.join(tempDir('e2e-outside'), 'hits.txt');
  const script = [
    "const fs=require('node:fs');const [file,port]=process.argv.slice(1);let n=0;fs.writeFileSync(file,'0');",
    "require('node:http').createServer((q,s)=>{n+=1;fs.writeFileSync(file,String(n));s.end();})",
    ".listen(Number(port),'127.0.0.1',()=>process.stdout.write('ready'));",
  ].join('');
  const child = spawn(process.execPath, ['-e', script, file, String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((resolve, reject) => {
    child.stdout.once('data', () => resolve());
    child.once('exit', (code) => reject(new Error(`the counter stopped (${code})`)));
  });
  return {
    url: `http://127.0.0.1:${port}`,
    hits: () => Number(readFileSync(file, 'utf8')),
    stop: () => {
      child.kill();
    },
  };
}

/** Takes a checkpoint from the timeline with a label and waits until its screenshots are done. */
export async function checkpoint(page: Page, label: string): Promise<string> {
  const timeline = page.getByTestId('preview-timeline');
  await timeline.getByTestId('checkpoint-label').fill(label);
  const posted = page.waitForRequest((r) => r.url().includes('/checkpoints') && r.method() === 'POST');
  await timeline.getByTestId('checkpoint-take').click();
  const req = await posted;
  expect(req.postDataJSON()).toEqual({ label });
  await expect(timeline.getByTestId('checkpoint-status')).toHaveText(t('tr', 'ui.preview.checkpoint.taken'));
  const item = timeline.getByTestId('timeline-item').filter({ hasText: label });
  await expect(item).toHaveCount(1);
  // The engine shoots in the background: pending first, then done with the root's thumbnail.
  await expect(item).toHaveAttribute('data-shots', 'done', { timeout: 90_000 });
  await expect(item.getByTestId('timeline-thumb')).toBeVisible();
  return (await item.getAttribute('data-id')) ?? '';
}

/** A real PNG of one colour, `width` × `height`, that a browser decodes. */
export function solidPng(width: number, height: number, rgb: readonly [number, number, number]): Buffer {
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB, no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Writes a screenshot at `rel` under `root`, last written at `at`. */
export function writeShot(root: string, rel: string, png: Buffer, at: number): void {
  const file = path.join(root, ...rel.split('/'));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, png);
  utimesSync(file, at / 1000, at / 1000);
}
