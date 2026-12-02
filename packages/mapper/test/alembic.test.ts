// group: BRM-DEDEKTOR
// D-10 Alembic (docs/10 §6.3): the revision chain decides the order the `upgrade()` steps are applied
// in, not the file names. A merge revision (`down_revision = ("a", "b")`) waits for both parents, a
// cycle of revisions is broken at the first file by path and still ends, the current template's
// annotated form (`revision: str = …`) is read, and a long chain is ordered in bounded time. Every
// column list and order below was worked out by hand from the revisions as written.
import type { MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { chainOrder } from '../src/detectors/database/alembic.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();
const lines = (...l: string[]) => `${l.join('\n')}\n`;
const tables = (map: ProjectMap): MapNode[] =>
  map.nodes.filter((n) => n.kind === 'table').sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

interface Col {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
}
const col = (name: string, type: string, nullable: boolean, primaryKey = false): Col => ({
  name,
  type,
  nullable,
  primaryKey,
});

/** The node of a table one Alembic revision creates and later ones change. */
const table = (key: string, path: string, line: number, excerpt: string, columns: Col[]): MapNode => ({
  id: `table:${key}`,
  kind: 'table',
  layer: 'data',
  title: key,
  path,
  line,
  facts: {
    columns,
    indexes: [],
    rls: 'unknown',
    policies: [],
    source: 'alembic',
    definedIn: [{ path, line, source: 'alembic' }],
    models: [],
    mismatches: [],
  },
  evidence: [{ path, line, excerpt }],
  confidence: 'certain',
});

/** Lines 1–7 of a revision; `def upgrade():` is then line 8 and its first step line 9. */
const head = (revision: string, down: string) => [
  'import sqlalchemy as sa',
  'from alembic import op',
  '',
  `revision = "${revision}"`,
  `down_revision = ${down}`,
  '',
  '',
];

describe('[BRM-DEDEKTOR] D-10 Alembic revision chain', () => {
  it('a merge revision with two parents comes after both, though its file name comes first', async () => {
    const map = await scan({
      // By path: 0_merge, a_right, b_left, c_base. By chain: a0, then c1 and b1 (path order), then m1.
      'alembic/versions/0_merge.py': lines(
        ...head('m1', '("b1", "c1")'),
        'def upgrade():',
        '    op.alter_column("items", "left_col", new_column_name="l")',
        '    op.alter_column("items", "right_col", new_column_name="r")',
      ),
      'alembic/versions/a_right.py': lines(
        ...head('c1', '"a0"'),
        'def upgrade():',
        '    op.add_column("items", sa.Column("right_col", sa.Text()))',
      ),
      'alembic/versions/b_left.py': lines(
        ...head('b1', '"a0"'),
        'def upgrade():',
        '    op.add_column("items", sa.Column("left_col", sa.Text()))',
      ),
      'alembic/versions/c_base.py': lines(
        ...head('a0', 'None'),
        'def upgrade():',
        '    op.create_table("items", sa.Column("id", sa.Integer(), primary_key=True))',
      ),
    });
    // create [id]; add right_col; add left_col; rename left_col → l; rename right_col → r.
    expect(tables(map)).toEqual([
      table(
        'items',
        'alembic/versions/c_base.py',
        9,
        'op.create_table("items", sa.Column("id", sa.Integer(), primary_key=True))',
        [col('id', 'Integer', false, true), col('r', 'Text', true), col('l', 'Text', true)],
      ),
    ]);
  });

  it('a cycle of revisions is broken at the first file by path; the chain goes on from there', async () => {
    const started = performance.now();
    const map = await scan({
      // a1 revises b1 and b1 revises a1: none is ready, so x_first (first by path) goes first.
      'alembic/versions/x_first.py': lines(
        ...head('a1', '"b1"'),
        'def upgrade():',
        '    op.create_table("t", sa.Column("id", sa.Integer(), primary_key=True))',
      ),
      'alembic/versions/y_second.py': lines(
        ...head('b1', '"a1"'),
        'def upgrade():',
        '    op.add_column("t", sa.Column("extra", sa.Text()))',
      ),
      'alembic/versions/z_third.py': lines(
        ...head('c1', '"b1"'),
        'def upgrade():',
        '    op.add_column("t", sa.Column("more", sa.Text()))',
      ),
      // A revision that names itself waits for nothing.
      'alembic/versions/s_self.py': lines(
        ...head('s1', '"s1"'),
        'def upgrade():',
        '    op.create_table("s", sa.Column("id", sa.Integer(), primary_key=True))',
      ),
    });
    expect(tables(map)).toEqual([
      table(
        's',
        'alembic/versions/s_self.py',
        9,
        'op.create_table("s", sa.Column("id", sa.Integer(), primary_key=True))',
        [col('id', 'Integer', false, true)],
      ),
      table(
        't',
        'alembic/versions/x_first.py',
        9,
        'op.create_table("t", sa.Column("id", sa.Integer(), primary_key=True))',
        [col('id', 'Integer', false, true), col('extra', 'Text', true), col('more', 'Text', true)],
      ),
    ]);
    expect(performance.now() - started).toBeLessThan(20_000);
  });

  it('the current template: annotated revision and down_revision with Union and Sequence types', async () => {
    const doc = (title: string, id: string, revises: string) => [
      `"""${title}`,
      '',
      `Revision ID: ${id}`,
      `Revises: ${revises}`,
      'Create Date: 2026-01-01 00:00:00.000000',
      '',
      '"""',
      'from typing import Sequence, Union',
      '',
      'from alembic import op',
      'import sqlalchemy as sa',
      '',
      '',
      '# revision identifiers, used by Alembic.',
    ];
    const map = await scan({
      // By path the second revision (aa_…) would come first and add a column to a table not yet made.
      'alembic/versions/aa_4d5e6f_add_age.py': lines(
        ...doc('add age', '4d5e6f', '1a2b3c'),
        'revision: str = "4d5e6f"',
        'down_revision: Union[str, Sequence[str], None] = "1a2b3c"',
        'branch_labels: Union[str, Sequence[str], None] = None',
        'depends_on: Union[str, Sequence[str], None] = None',
        '',
        '',
        'def upgrade() -> None:',
        '    op.add_column("users", sa.Column("age", sa.Integer(), nullable=True))',
      ),
      'alembic/versions/zz_1a2b3c_add_users.py': lines(
        ...doc('add users', '1a2b3c', ''),
        'revision: str = "1a2b3c"', //                                    15
        'down_revision: Union[str, None] = None',
        'branch_labels: Union[str, Sequence[str], None] = None',
        'depends_on: Union[str, Sequence[str], None] = None',
        '',
        '',
        'def upgrade() -> None:', //                                       21
        '    op.create_table(', //                                         22
        '        "users",',
        '        sa.Column("id", sa.Integer(), nullable=False),',
        '        sa.Column("name", sa.Text(), nullable=False),',
        '        sa.PrimaryKeyConstraint("id"),',
        '    )',
        '',
        '',
        'def downgrade() -> None:',
        '    op.drop_table("users")',
      ),
    });
    expect(tables(map)).toEqual([
      table('users', 'alembic/versions/zz_1a2b3c_add_users.py', 22, 'op.create_table(', [
        col('id', 'Integer', false, true),
        col('name', 'Text', false),
        col('age', 'Integer', true),
      ]),
    ]);
  });
});

describe('[BRM-DEDEKTOR] D-10 Alembic chain order on hostile input', () => {
  const rev = (rel: string, revision: string, down: string[]) => ({ rel, data: { revision, down } });
  const pad = (i: number) => String(i).padStart(5, '0');

  it('5,000 revisions whose file names run against the chain: ordered by the chain, quickly', () => {
    const n = 5000;
    // r0 ← r1 ← … ← r4999; the file of r_i is named so that r4999 comes first by path.
    const files = Array.from({ length: n }, (_, i) =>
      rev(`v/${pad(n - 1 - i)}.py`, `r${i}`, i === 0 ? [] : [`r${i - 1}`]),
    );
    const t0 = performance.now();
    const order = chainOrder(files);
    const ms = performance.now() - t0;
    expect(order.map((f) => f.data.revision)).toEqual(Array.from({ length: n }, (_, i) => `r${i}`));
    expect(ms).toBeLessThan(1000);
  });

  it('20,000 revisions: a wide merge, a long cycle and broken links finish in bounded time', () => {
    const n = 10_000;
    // A root, 9,998 heads that revise it (path order among them), and one merge of them all.
    const heads = Array.from({ length: n - 2 }, (_, i) => rev(`w/b${pad(i)}.py`, `h${i}`, ['root']));
    const wide = [
      rev(
        'w/a_merge.py',
        'merge',
        heads.map((h) => h.data.revision),
      ),
      ...heads,
      rev('w/c_root.py', 'root', []),
    ];
    // A cycle of 10,000: c_i revises c_{i+1}, the last revises c_0, and one link names nothing known.
    const cyc = Array.from({ length: n }, (_, i) =>
      rev(`x/c${pad(i)}.py`, `c${i}`, i === 17 ? ['missing', `c${i + 1}`] : [`c${(i + 1) % n}`]),
    );
    const t0 = performance.now();
    const a = chainOrder(wide);
    const b = chainOrder(cyc);
    const ms = performance.now() - t0;
    expect(a.map((f) => f.rel)).toEqual(['w/c_root.py', ...heads.map((h) => h.rel), 'w/a_merge.py']);
    // None is ready: c0 is first by path; then c9999 (it revises c0), c9998, … down to c1.
    expect(b.map((f) => f.data.revision)).toEqual(['c0', ...Array.from({ length: n - 1 }, (_, i) => `c${n - 1 - i}`)]);
    expect(ms).toBeLessThan(1000);
  });
});
