// group: ALT-TAHMIN
// A recorded session played with someone watching the workshop all along (docs/09 §9, docs/19 §6):
// each forecast kept on the way is set beside what came true and its deviation is reported. The
// expected forecasts were worked out by hand (fixtures/replays/expected/NOTLAR.md), never copied
// from this output. At least half must fall inside their range; the gate prints the figures.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AccuracyReport, parseReplay, withinRange } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { playForecasts } from '../src/replay/offline.ts';
import type { ForecastCheckRow } from '../src/store/index.ts';

const ROOT = fileURLToPath(new URL('../../../fixtures/replays/', import.meta.url));
const T0 = 1_795_176_000_000;
const NARRATED = ['ozellik-ekleme', 'hata-duzeltme', 'alt-ajan-izin'] as const;

const round = (x: number) => Math.round(x * 10_000) / 10_000;
const flow = (name: string) => parseReplay(fs.readFileSync(path.join(ROOT, `${name}.jsonl`), 'utf8'));

const tally = { forecasts: 0, inRange: 0, share: 0, open: 0, deviations: '' };

afterAll(() => {
  const metrics = process.env.GATE_METRICS_FILE;
  if (metrics) fs.appendFileSync(metrics, `${JSON.stringify({ group: 'ALT-TAHMIN', ...tally })}\n`);
});

/** A kept forecast as the expected file writes it: seconds into the flow, the subject without the project. */
function shown(c: ForecastCheckRow, projectId: string) {
  const subject = c.subject.startsWith(`${projectId}|`) ? c.subject.slice(projectId.length + 1) : c.subject;
  const base = { kind: c.kind, subject, madeAt: (c.madeAt - T0) / 1000, low: c.low, mid: c.mid, high: c.high };
  if (c.actual === undefined) return { ...base, resetsAt: ((c.resetsAt ?? 0) - T0) / 1000 };
  return {
    ...base,
    actual: c.actual,
    censored: c.censored,
    inRange: withinRange({ ...c, actual: c.actual }),
    deviation: round(Math.abs(c.actual - c.mid) / c.actual),
  };
}

const rounded = (r: AccuracyReport) =>
  r.ok
    ? { ...r, inRange: round(r.inRange), ...(r.medianError === undefined ? {} : { medianError: round(r.medianError) }) }
    : r;

const order = (a: { kind: string; madeAt: number }, b: { kind: string; madeAt: number }) =>
  (a.kind === b.kind ? 0 : a.kind === 'step' ? -1 : 1) || a.madeAt - b.madeAt;

describe('[ALT-TAHMIN] a recorded session: each forecast against what came true', () => {
  it('tahmin-gorevler: six step and two limit forecasts settle, the weekly one stays open; most fall inside', async () => {
    const parsed = flow('tahmin-gorevler');
    expect(parsed.invalid).toEqual([]);
    const run = await playForecasts(parsed.lines);
    expect([run.failed, run.skipped]).toEqual([0, 0]);
    expect(run.projects).toHaveLength(1);
    const project = run.projects[0] ?? '';
    const expected = JSON.parse(fs.readFileSync(path.join(ROOT, 'expected', 'tahmin-gorevler.json'), 'utf8')) as {
      settled: Array<{ inRange: boolean; deviation: number }>;
      open: unknown[];
      steps: unknown;
      limits: unknown;
      inRange: number;
    };
    const settled = run.settled.map((c) => shown(c, project)).sort(order);
    const inside = settled.filter((c) => 'inRange' in c && c.inRange).length;
    tally.forecasts = settled.length;
    tally.inRange = inside;
    tally.share = settled.length === 0 ? 0 : round(inside / settled.length);
    tally.open = run.open.length;
    tally.deviations = settled.map((c) => ('deviation' in c ? c.deviation : '')).join(' / ');

    expect(settled).toEqual(expected.settled);
    expect(run.open.map((c) => shown(c, project)).sort(order)).toEqual(expected.open);
    const accuracy = run.accuracy(project);
    expect({ steps: rounded(accuracy.steps), limits: rounded(accuracy.limits) }).toEqual({
      steps: expected.steps,
      limits: expected.limits,
    });
    expect(tally.share).toBe(expected.inRange);
    expect(tally.share).toBeGreaterThanOrEqual(0.5);
  });

  it('the narrated flows keep no forecast: they have no plan, and one limit reading is not enough', async () => {
    for (const name of NARRATED) {
      const run = await playForecasts(flow(name).lines);
      expect([name, run.failed, run.skipped, run.settled, run.open]).toEqual([name, 0, 0, [], []]);
    }
  });
});
