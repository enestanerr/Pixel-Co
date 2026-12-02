// group: ENT-DEPO, BRM-MCP
// An agent's checkpoints take a git reference at most once a minute per project (A11 gate finding 7):
// an agent calling the tool in a loop would otherwise start git and write objects and references each
// time. One made sooner is kept without it, `git` named in what it lacks. The person's checkpoints and
// the automatic ones are never held back. A fake git writes down what it is asked; the times are set
// by hand against the 60 s bound.
import { type CheckpointGit, FixedClock, SeqSource } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../src/store/index.ts';
import { AGENT_GIT_EVERY_MS, CheckpointBook } from '../src/tasks/checkpoints.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const HEAD = 'c'.repeat(40);

function rig(roots: Record<string, string> = { P1: '/work/shop', P2: '/work/blog' }) {
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  const taken: Array<[string, string]> = [];
  const dropped: Array<[string, string[]]> = [];
  const book = new CheckpointBook({
    store,
    clock,
    ids: new SeqSource('K'),
    parts: { root: (id) => roots[id] },
    git: {
      take: async (root, id): Promise<CheckpointGit> => {
        taken.push([root, id]);
        return { kind: 'clean', head: HEAD, object: HEAD, ref: `refs/test/${id}`, untracked: 0 };
      },
      drop: async (root, ids) => {
        dropped.push([root, [...ids]]);
      },
    },
  });
  const at = (ms: number) => clock.set(T0 + ms);
  return { clock, store, book, taken, dropped, at };
}

describe('[ENT-DEPO] an agent takes a git reference at most once a minute per project', () => {
  it('the bound is the 60 s the automatic checkpoints merge on', () => {
    expect(AGENT_GIT_EVERY_MS).toBe(60_000);
  });

  it('first one takes it; at +30 s and +59.999 s none; at +60 s again', async () => {
    const r = rig();
    expect(r.book.gitHeldBack('P1', 'agent')).toBe(false);
    const first = r.book.add('P1', 'one', 'agent', 's1');
    await r.book.idle();
    expect(r.taken).toEqual([['/work/shop', first.id]]);
    expect(r.store.checkpointDetail('P1', first.id)?.missing).toEqual(['scorecard', 'map', 'shots']);

    r.at(30 * S);
    expect(r.book.gitHeldBack('P1', 'agent')).toBe(true);
    const second = r.book.add('P1', 'two', 'agent', 's1');
    r.at(60 * S - 1);
    const third = r.book.add('P1', 'three', 'agent', 's1');
    await r.book.idle();
    // No git work at all for them: still one take.
    expect(r.taken).toHaveLength(1);
    for (const row of [second, third]) {
      expect(row.missing).toEqual(['git', 'scorecard', 'map', 'shots']);
      const detail = r.store.checkpointDetail('P1', row.id);
      expect(detail?.git).toBeUndefined();
      expect(detail?.missing).toEqual(['git', 'scorecard', 'map', 'shots']);
    }

    r.at(60 * S);
    expect(r.book.gitHeldBack('P1', 'agent')).toBe(false);
    const fourth = r.book.add('P1', 'four', 'agent', 's1');
    await r.book.idle();
    expect(r.taken).toEqual([
      ['/work/shop', first.id],
      ['/work/shop', fourth.id],
    ]);
    // The window starts again from the fourth: +90 s is 30 s after it.
    r.at(90 * S);
    expect(r.book.gitHeldBack('P1', 'agent')).toBe(true);
  });

  it('the person and the automatic checkpoints are never held back, nor do they start the window', async () => {
    const r = rig();
    r.book.add('P1', 'agent', 'agent');
    for (let i = 1; i <= 3; i++) {
      r.at(i * S);
      expect(r.book.gitHeldBack('P1', 'person')).toBe(false);
      expect(r.book.gitHeldBack('P1', 'auto')).toBe(false);
      r.book.add('P1', `mine ${i}`, 'person');
      r.book.add('P1', `auto ${i}`, 'auto');
    }
    await r.book.idle();
    expect(r.taken).toHaveLength(7);
    // A fresh book: the person's checkpoints do not hold back the agent's first one.
    const s = rig();
    s.book.add('P1', 'mine', 'person');
    s.at(S);
    expect(s.book.gitHeldBack('P1', 'agent')).toBe(false);
  });

  it('each project has its own window', async () => {
    const r = rig();
    r.book.add('P1', 'shop', 'agent');
    r.at(10 * S);
    expect(r.book.gitHeldBack('P2', 'agent')).toBe(false);
    const blog = r.book.add('P2', 'blog', 'agent');
    expect(r.book.gitHeldBack('P1', 'agent')).toBe(true);
    await r.book.idle();
    expect(r.taken.map(([root]) => root)).toEqual(['/work/shop', '/work/blog']);
    expect(r.taken[1]?.[1]).toBe(blog.id);
  });

  it('a clock set back counts as time gone by: the bound never holds git back for good', () => {
    const r = rig();
    r.at(120 * S);
    r.book.add('P1', 'late', 'agent');
    r.at(0);
    expect(r.book.gitHeldBack('P1', 'agent')).toBe(false);
  });

  it('a book without git or parts holds nothing back', () => {
    const store = new MemoryStore();
    const book = new CheckpointBook({ store, clock: new FixedClock(T0), ids: new SeqSource('K') });
    book.add('P1', 'one', 'agent');
    expect(book.gitHeldBack('P1', 'agent')).toBe(false);
  });
});
