// The trees the mod draws (docs/13 §3, §5): the band's row from the parts core lays out, and the
// pane's four tabs. Built with the host's `h` over the surface's own elements; only Box, Text,
// Button and Link, which every surface has. No text is cut: rows wrap. Every engine text arrives
// cleaned (clean.ts); the Attention tab shows each task's whole prompt, the very text "Send now"
// submits (docs/20 TH-15).
import type { BandState, ModPane, ModPaneTask, Tone } from '@seyir/core';
import { BAND_GAP, type BandKey, type BandPart, bandText, barCells } from '@seyir/core/band';
import type { Color, ElementTable, RenderNode } from './host.ts';

type Lang = 'tr' | 'en';

const STATE_COLORS: Readonly<Record<BandState, Color>> = {
  working: 'suggestion',
  waiting: 'warning',
  done: 'success',
  failed: 'error',
};

const TONE_COLORS: Readonly<Record<Tone, Color | undefined>> = {
  info: undefined,
  work: undefined,
  wait: 'warning',
  good: 'success',
  bad: 'error',
  risk: 'warning',
};

const toned = (tone: Tone) => {
  const color = TONE_COLORS[tone];
  return color === undefined ? {} : { color };
};

function limitColor(percent: number): { color?: Color; dimColor?: boolean } {
  if (percent >= 90) return { color: 'error' };
  if (percent >= 75) return { color: 'warning' };
  return {};
}

function partNode(t: ElementTable, p: BandPart): RenderNode | null | undefined {
  const { Text, Link } = t;
  switch (p.kind) {
    case 'mark':
      return h(Text, { color: STATE_COLORS[p.state] }, p.text);
    case 'sentence':
      return h(Text, toned(p.tone), p.text);
    case 'phase':
    case 'remaining':
      return h(Text, { dimColor: true }, p.text);
    case 'progress':
      return h(Text, {}, p.text);
    case 'limit':
      return h(Text, limitColor(p.percent), p.text);
    case 'alerts':
    case 'versions':
    case 'reason':
      return h(Text, { color: 'warning' }, p.text);
    case 'tasks':
      return h(Text, { color: 'suggestion' }, p.text);
    case 'link':
      return h(Text, {}, h(Link, { href: p.href, label: p.text }));
  }
}

/** The band's row: the parts side by side, wrapping onto a second row rather than cutting. */
export function drawBand(t: ElementTable, parts: readonly BandPart[]): RenderNode | null | undefined {
  return h(t.Box, { flexDirection: 'row', flexWrap: 'wrap', columnGap: BAND_GAP }, ...parts.map((p) => partNode(t, p)));
}

export const TABS = ['now', 'plan', 'fuel', 'attention'] as const;
export type Tab = (typeof TABS)[number];

const TAB_KEYS: Readonly<Record<Tab, BandKey>> = {
  now: 'band.tab.now',
  plan: 'band.tab.plan',
  fuel: 'band.tab.fuel',
  attention: 'band.tab.attention',
};

const EMPTY_KEYS: Readonly<Record<Tab, BandKey>> = {
  now: 'band.pane.empty.now',
  plan: 'band.pane.empty.plan',
  fuel: 'band.pane.empty.fuel',
  attention: 'band.pane.empty.attention',
};

type StepStatus = ModPane['plan'][number]['status'];

const STEP_MARKS: Readonly<Record<StepStatus, { mark: string; color?: Color; dimColor?: boolean }>> = {
  done: { mark: '✓', color: 'success' },
  active: { mark: '●', color: 'suggestion' },
  pending: { mark: '○', dimColor: true },
  skipped: { mark: '–', dimColor: true },
  blocked: { mark: '✕', color: 'error' },
};

/**
 * Characters of text the Attention tab draws at most. The host draws the first 100,000 characters
 * of a tree and cuts the rest; a task whose prompt would not fit whole is not drawn (nor offered),
 * and one line says how many more wait, so nothing "Send now" submits is ever cut on screen.
 */
export const PANE_TEXT_BUDGET = 90_000;

/** Whether a task has a prompt to read: one of nothing but spaces is not offered. */
export const sendable = (task: ModPaneTask): boolean => task.prompt.trim() !== '';

export interface PaneView {
  status: 'waiting' | 'ok' | 'down' | 'refused';
  pane: ModPane | undefined;
  lang: Lang;
  tab: Tab;
  /** Tasks handed on in this session, not yet gone from the engine's list. */
  sent: ReadonlySet<string>;
  onTab: (tab: Tab) => void;
  onSend: (task: ModPaneTask) => void;
  onCancel: (task: ModPaneTask) => void;
}

function attention(t: ElementTable, v: PaneView, pane: ModPane): (RenderNode | null | undefined)[] {
  const { Box, Text, Button } = t;
  const nodes: (RenderNode | null | undefined)[] = [];
  const send = bandText(v.lang, 'band.sendNow');
  const cancel = bandText(v.lang, 'band.cancel');
  let used = 0;
  for (const alert of pane.alerts) {
    const text = `⚠ ${alert.text}`;
    used += text.length;
    nodes.push(h(Text, toned(alert.tone), text));
  }
  for (const [i, task] of pane.tasks.entries()) {
    const done = v.sent.has(task.id);
    const offered = !done && sendable(task);
    const shown = done ? `${task.text} · ${bandText(v.lang, 'band.sent')}` : offered ? task.prompt : task.text;
    const cost = shown.length + (offered ? send.length : 0) + (done ? 0 : cancel.length);
    if (used + cost > PANE_TEXT_BUDGET) {
      const count = pane.tasks.length - i;
      nodes.push(h(Text, { dimColor: true }, bandText(v.lang, 'band.pane.moreTasks', { count })));
      break;
    }
    used += cost;
    if (done) {
      nodes.push(h(Text, { dimColor: true }, shown));
      continue;
    }
    const buttons = [
      offered
        ? h(Button, { key: `send-${task.id}`, label: send, variant: 'primary', onPress: () => v.onSend(task) })
        : null,
      h(Button, { key: `cancel-${task.id}`, label: cancel, onPress: () => v.onCancel(task) }),
    ];
    nodes.push(
      h(
        Box,
        { flexDirection: 'column', marginTop: 1 },
        h(Text, { wrap: 'wrap' }, shown),
        h(Box, { flexDirection: 'row', columnGap: 1 }, buttons),
      ),
    );
  }
  return nodes;
}

function tabContent(t: ElementTable, v: PaneView): RenderNode[] {
  const { Text } = t;
  const line = (key: BandKey, style: Record<string, unknown>): RenderNode[] => [
    h(Text, style, bandText(v.lang, key)) as RenderNode,
  ];
  if (v.status === 'down') return line('band.pane.noEngine', { color: 'warning' });
  if (v.status === 'refused') return line('band.refused', { color: 'warning' });
  const pane = v.pane;
  // Nothing has come yet: say so, rather than an empty tab that reads as "nothing to look at".
  if (v.status === 'waiting' || pane === undefined) return line('band.pane.loading', { dimColor: true });
  const nodes: (RenderNode | null | undefined)[] = [];
  switch (v.tab) {
    case 'now':
      for (const row of pane.now) nodes.push(h(Text, toned(row.tone), `${'  '.repeat(row.depth)}${row.text}`));
      break;
    case 'plan':
      for (const step of pane.plan) {
        const { mark, ...style } = STEP_MARKS[step.status];
        nodes.push(h(Text, style, `${mark} ${step.text}`));
      }
      break;
    case 'fuel':
      for (const row of pane.fuel) {
        const bar = row.percent === undefined ? '' : `${barCells(row.percent, 100)} `;
        nodes.push(h(Text, {}, `${row.label}  ${bar}${row.text}`));
      }
      break;
    case 'attention':
      nodes.push(...attention(t, v, pane));
      break;
  }
  const drawn = nodes.filter((n): n is RenderNode => n !== null && n !== undefined);
  return drawn.length > 0 ? drawn : line(EMPTY_KEYS[v.tab], { dimColor: true });
}

/** The pane: a row of tab buttons, then the chosen tab. */
export function drawPane(t: ElementTable, v: PaneView): RenderNode | null | undefined {
  const { Box, Button } = t;
  const tabs = TABS.map((tab) =>
    h(Button, {
      key: `tab-${tab}`,
      label: bandText(v.lang, TAB_KEYS[tab]),
      ...(tab === v.tab ? { variant: 'primary' } : { dimColor: true }),
      onPress: () => v.onTab(tab),
    }),
  );
  return h(
    Box,
    { flexDirection: 'column', rowGap: 1 },
    h(Box, { flexDirection: 'row', flexWrap: 'wrap', columnGap: 1 }, ...tabs),
    h(Box, { flexDirection: 'column' }, ...tabContent(t, v)),
  );
}
