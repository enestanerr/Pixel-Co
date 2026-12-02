// group: BRM-DEDEKTOR
// D-18 run kinds (docs/10 §6.4): the name says the kind first, then the command does; a command
// gets the same kind whichever file it comes from, and a program run once for a task (seeding, a
// migration, a report) is not "start". Every kind below was worked out by hand from the table in
// docs/10 §6.4.
import type { ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { runKind } from '../src/detectors/run-commands.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();
const kinds = (map: ProjectMap) => map.runCommands.map((r) => `${r.kind} | ${r.command} | ${r.source}`);

describe('[BRM-DEDEKTOR] D-18 run kinds by name', () => {
  it.each([
    ['dev', 'dev'],
    ['serve', 'dev'],
    ['watch:css', 'dev'],
    ['start', 'start'],
    ['run', 'start'],
    ['start:prod', 'start'],
    ['test', 'test'],
    ['e2e', 'test'],
    ['coverage', 'test'],
    ['build', 'build'],
    ['compile', 'build'],
    ['lint', 'lint'],
    ['format', 'lint'],
    ['check', 'lint'],
    ['typecheck', 'lint'],
    ['install', 'install'],
    ['setup', 'install'],
    ['prepare', 'install'],
  ])('%s is %s', (name, kind) => expect(runKind(name, '')).toBe(kind));

  it('a name that only begins like one says nothing: runner, starter, devtools', () => {
    expect(runKind('runner', '')).toBe('other');
    expect(runKind('starter', '')).toBe('other');
    expect(runKind('devtools', '')).toBe('other');
  });
});

describe('[BRM-DEDEKTOR] D-18 run kinds by command', () => {
  it.each([
    ['vite', 'dev'],
    ['next dev', 'dev'],
    ['flask run', 'dev'],
    ['python manage.py runserver', 'dev'],
    ['uvicorn app.main:app --reload', 'dev'],
    ['next start', 'start'],
    ['uvicorn app.main:app', 'start'],
    ['gunicorn app:app', 'start'],
    ['node server.js', 'start'],
    ['go run .', 'start'],
    ['python app.py', 'start'],
    ['docker compose up', 'start'],
    ['docker build -t demo .', 'build'],
    ['vite build', 'build'],
    ['tsc -p .', 'build'],
    ['pytest -q', 'test'],
    ['go test ./...', 'test'],
    ['ruff check .', 'lint'],
    ['eslint .', 'lint'],
    ['prettier --write .', 'lint'],
    ['pnpm install', 'install'],
    ['pip install -r requirements.txt', 'install'],
    ['python -m scripts.seed_items', 'other'],
    ['node scripts/seed.js', 'other'],
    ['python tools/report.py', 'other'],
    ['alembic upgrade head', 'other'],
    ['changeset publish', 'other'],
    // a tool the classifier does not know: its own command words say the kind
    ['npx supabase start', 'start'],
    ['npx supabase functions serve notify', 'dev'],
    ['pnpm dlx wrangler dev', 'dev'],
    ['PORT=3000 npx supabase start', 'start'],
    ['npx supabase gen types typescript --local', 'other'],
    ['npx supabase db reset', 'other'],
    ['npx prisma migrate dev', 'other'],
    ['npx some-tool --config dev.json start', 'other'],
  ])('%s is %s', (command, kind) => expect(runKind('x', command)).toBe(kind));
});

describe('[BRM-DEDEKTOR] D-18 one kind whichever file says it', () => {
  it('make run, npm run serve and a seed script get the same kind in a Makefile, package.json and a README', async () => {
    const map = await scan({
      Makefile: 'run:\n\tgo run .\nseed:\n\tpython -m scripts.seed_items\n',
      'package.json': JSON.stringify({ name: 'a', scripts: { serve: 'node server.js' } }, null, 2),
      'README.md': [
        '```sh',
        'make run',
        'go run .',
        'npm run serve',
        'make seed',
        'python -m scripts.seed_items',
        'docker compose up',
        '```',
        '',
      ].join('\n'),
    });
    expect(kinds(map).sort()).toEqual([
      'dev | npm run serve | README',
      'dev | npm run serve | package.json',
      'other | make seed | Makefile',
      'other | make seed | README',
      'other | python -m scripts.seed_items | README',
      'start | docker compose up | README',
      'start | go run . | README',
      'start | make run | Makefile',
      'start | make run | README',
    ]);
  });
});
