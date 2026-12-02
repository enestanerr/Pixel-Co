// group: BRM-PLAN, ENT-KURULUM
// `init` (docs/12 §6): the skeleton it writes into an empty or missing folder is one the plan
// parser reads, its progress table gives every step a status, and its instruction file carries
// the contract section. A folder with anything in it is refused and nothing is written there.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brand, envVar, mergePlan, parsePlanFile } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, runCli } from '../src/main.ts';

const P = `mcp__${brand.mcpServerName}__`;

let root: string;
let user: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'cli-iskelet-'));
  user = path.join(root, 'user');
  mkdirSync(user);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function make(answer?: string) {
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const io: CliIo = {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    env: { CLAUDE_CONFIG_DIR: path.join(user, '.agent'), [envVar.home]: path.join(user, '.home'), [envVar.lang]: 'en' },
    locale: 'en-US',
    home: user,
    ...(answer === undefined
      ? {}
      : {
          ask: async (q: string) => {
            asked.push(q);
            return answer;
          },
        }),
  };
  return { io, out, err, asked };
}

const read = (dir: string, name: string) => readFileSync(path.join(dir, name), 'utf8');

describe('[BRM-PLAN] the init skeleton', () => {
  it('a Turkish skeleton: the plan parses into phases and works, the progress table gives them a status', async () => {
    const dir = path.join(root, 'yeni-proje');
    const f = make();
    expect(await runCli(['init', dir, '--lang', 'tr', '--yes'], f.io)).toBe(0);
    expect(f.err).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual(['.gitignore', 'CLAUDE.md', 'ILERLEME.md', 'PLAN.md']);

    const plan = parsePlanFile(read(dir, 'PLAN.md'));
    expect(plan).toEqual([
      { id: 'A1', title: 'İlk sürüm', weight: 1, line: 6 },
      { id: 'A1.1', title: 'Projenin iskeletini kur', weight: 1, line: 8, parentId: 'A1' },
      { id: 'A1.2', title: 'İlk özelliği yaz', weight: 1, line: 9, parentId: 'A1' },
      { id: 'A1.3', title: 'Testleri yaz ve çalıştır', weight: 1, line: 10, parentId: 'A1' },
      { id: 'A2', title: 'Sonraki adımlar', weight: 1, line: 12 },
      { id: 'A2.1', title: 'İlk geri bildirimi ele al', weight: 1, line: 14, parentId: 'A2' },
    ]);
    const progress = parsePlanFile(read(dir, 'ILERLEME.md'));
    expect(progress.map((s) => [s.id, s.status])).toEqual([
      ['A1.1', 'pending'],
      ['A1.2', 'pending'],
      ['A1.3', 'pending'],
      ['A2.1', 'pending'],
    ]);
    expect(mergePlan(plan, progress)).toEqual({
      steps: [
        { id: 'A1', title: 'İlk sürüm', status: 'pending', weight: 1 },
        { id: 'A1.1', title: 'Projenin iskeletini kur', status: 'pending', weight: 1, parentId: 'A1' },
        { id: 'A1.2', title: 'İlk özelliği yaz', status: 'pending', weight: 1, parentId: 'A1' },
        { id: 'A1.3', title: 'Testleri yaz ve çalıştır', status: 'pending', weight: 1, parentId: 'A1' },
        { id: 'A2', title: 'Sonraki adımlar', status: 'pending', weight: 1 },
        { id: 'A2.1', title: 'İlk geri bildirimi ele al', status: 'pending', weight: 1, parentId: 'A2' },
      ],
      unreadable: [],
    });
    // Writing "Bitti" in the table is all it takes to finish a step.
    const edited = read(dir, 'ILERLEME.md').replace(
      '| A1.1 | Projenin iskeletini kur | Başlamadı |',
      '| A1.1 | Projenin iskeletini kur | Bitti |',
    );
    const merged = mergePlan(plan, parsePlanFile(edited)).steps;
    expect(merged.find((s) => s.id === 'A1.1')?.status).toBe('done');
    expect(merged.find((s) => s.id === 'A1')?.status).toBe('active');

    const instructions = read(dir, 'CLAUDE.md');
    expect(instructions.startsWith('# yeni-proje\n\n')).toBe(true);
    expect(instructions).toContain(`\n<!-- ${brand.cli}:begin -->\n## ${brand.name} ile izlenebilir çalışma\n`);
    expect(instructions).toContain(`2. Planını \`${P}plan_report\` ile bildir`);
    expect(instructions).toContain(
      '\nBu projenin planı `PLAN.md`, `ILERLEME.md` dosyalarında da tutuluyor; bildirdiğin planı ve adım durumlarını bu dosyalarla eş tut.\n',
    );
    expect(instructions.endsWith(`<!-- ${brand.cli}:end -->\n`)).toBe(true);
    expect(read(dir, '.gitignore').split('\n')).toContain('.env');
  });

  it('an English skeleton names PROGRESS.md and parses the same way; the output lists what it writes', async () => {
    const dir = path.join(root, 'new-app');
    const f = make();
    expect(await runCli(['init', dir, '--lang', 'en', '--yes'], f.io)).toBe(0);
    expect(readdirSync(dir).sort()).toEqual(['.gitignore', 'CLAUDE.md', 'PLAN.md', 'PROGRESS.md']);
    const plan = parsePlanFile(read(dir, 'PLAN.md'));
    expect(plan.map((s) => [s.id, s.title, s.parentId])).toEqual([
      ['A1', 'First version', undefined],
      ['A1.1', 'Set up the project skeleton', 'A1'],
      ['A1.2', 'Write the first feature', 'A1'],
      ['A1.3', 'Write and run the tests', 'A1'],
      ['A2', 'Next steps', undefined],
      ['A2.1', 'Handle the first feedback', 'A2'],
    ]);
    const merged = mergePlan(plan, parsePlanFile(read(dir, 'PROGRESS.md')));
    expect(merged.steps.map((s) => s.status)).toEqual([
      'pending',
      'pending',
      'pending',
      'pending',
      'pending',
      'pending',
    ]);
    expect(merged.unreadable).toEqual([]);
    expect(read(dir, 'CLAUDE.md')).toContain(
      '\nThis project also keeps its plan in `PLAN.md`, `PROGRESS.md`; keep the plan and the step statuses you report in step with these files.\n',
    );

    expect(f.out.slice(0, 5)).toEqual([
      `These files will be written into ${dir}:`,
      '  PLAN.md (14 lines)',
      '  PROGRESS.md (10 lines)',
      '  CLAUDE.md (19 lines)',
      '  .gitignore (15 lines)',
    ]);
    expect(f.out).toContain('--- /dev/null');
    expect(f.out).toContain('+++ b/PLAN.md');
    expect(f.out.slice(-2)).toEqual([
      `Skeleton written: ${dir}`,
      `Next: describe the project to the agent in a paragraph and ask it to fill in the plan file; the /${P}make-trackable prompt has it do that.`,
    ]);
  });

  it('refuses a folder that is not empty and writes nothing there', async () => {
    const dir = path.join(root, 'existing');
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'notes.txt'), 'mine\n');
    const f = make('y');
    expect(await runCli(['init', dir, '--yes'], f.io)).toBe(1);
    expect(f.err).toEqual([
      `${dir} is not empty; init writes only into an empty or missing folder and wrote nothing here. To add the contract to an existing project: ${brand.cli} setup --contract ${dir}`,
    ]);
    expect(f.out).toEqual([]);
    expect(f.asked).toEqual([]);
    expect(readdirSync(dir)).toEqual(['notes.txt']);
    expect(read(dir, 'notes.txt')).toBe('mine\n');

    // A file in place of the folder is not a folder.
    const file = path.join(root, 'plain.txt');
    writeFileSync(file, 'x');
    const g = make();
    expect(await runCli(['init', file, '--yes'], g.io)).toBe(1);
    expect(g.err).toEqual([`${file} is not a folder; nothing was written.`]);
    expect(read(root, 'plain.txt')).toBe('x');
  });

  it('asks first: no answer, or a no, writes nothing; an empty folder that exists is used', async () => {
    const dir = path.join(root, 'empty');
    mkdirSync(dir);
    const silent = make();
    expect(await runCli(['init', dir], silent.io)).toBe(1);
    expect(silent.err).toEqual(['Could not ask for confirmation; add --yes to apply.']);
    expect(readdirSync(dir)).toEqual([]);

    const no = make('n');
    expect(await runCli(['init', dir], no.io)).toBe(0);
    expect(no.asked).toEqual(['Write these files? [y/N] ']);
    expect(no.out.at(-1)).toBe('Nothing was written.');
    expect(readdirSync(dir)).toEqual([]);

    const missing = path.join(root, 'never-made');
    expect(await runCli(['init', missing], make('n').io)).toBe(0);
    expect(existsSync(missing)).toBe(false);

    const yes = make('y');
    expect(await runCli(['init', dir], yes.io)).toBe(0);
    expect(readdirSync(dir).sort()).toEqual(['.gitignore', 'CLAUDE.md', 'PLAN.md', 'PROGRESS.md']);
  });

  it('refuses the home folder and a wrong language, and takes one folder only', async () => {
    const home = make();
    expect(await runCli(['init', user, '--yes'], home.io)).toBe(1);
    expect(home.err).toEqual([
      "~ is too broad for a project: a drive root, the home folder, a system folder or the agent's own folder cannot be one.",
    ]);
    const lang = make();
    expect(await runCli(['init', path.join(root, 'x'), '--lang', 'de'], lang.io)).toBe(2);
    expect(lang.err).toEqual(['Give tr or en for --lang.']);
    const two = make();
    expect(await runCli(['init', path.join(root, 'a'), path.join(root, 'b')], two.io)).toBe(2);
    expect(two.err[1]).toBe(`Usage: ${brand.cli} init [folder] [--lang tr|en] [--yes]`);
    expect(readdirSync(root)).toEqual(['user']);
  });
});
