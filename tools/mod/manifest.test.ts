// group: BRM-MOD
// The plugin's files (decision 0029 items 1–11): the manifest's version is the engine's, its
// settings are the four the mod reads, hooks.json carries level 1's hooks with the plugin's mark
// (`?via=plugin`), the MCP entry is level 2's with the same mark, the marketplace lists the one
// plugin, the mod's timings are the route's, the skills are there, the README lists exactly what
// the mod's source reaches on `$`, and the English words say "pane", never "panel".
import fs from 'node:fs';
import path from 'node:path';
import {
  brand,
  GUARD_ANSWER_MS,
  GUARD_MATCHER,
  GUARD_REASON_MAX,
  GUARD_RULES,
  MOD_GUARD_INPUT_MAX,
  MOD_GUARD_PATH,
  MOD_REFRESH_MS,
  MOD_RETRY_MS,
  MOD_TICK_WAIT_MS,
  ModGuardRequest,
} from '@seyir/core';
import { describe, expect, it } from 'vitest';
import {
  CLAUDE_CODE_HOOK_EVENTS,
  CLAUDE_CODE_HOOK_PATH,
  hookHandler,
} from '../../packages/adapters/src/claude-code/setup.ts';
import { bandEn } from '../../packages/core/src/i18n/band.ts';
import * as constants from '../../plugin/src/constants.ts';
import { root } from '../lib.ts';

const readJson = (rel: string): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
const readText = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
// Claude Code's own placeholders, spelled as the plugin's JSON files carry them.
// biome-ignore lint/suspicious/noTemplateCurlyInString: a Claude Code placeholder, not a template
const PORT = '${user_config.port}';
// biome-ignore lint/suspicious/noTemplateCurlyInString: a Claude Code placeholder, not a template
const TOKEN = '${user_config.token}';

describe('[BRM-MOD] plugin.json', () => {
  const manifest = readJson('plugin/.claude-plugin/plugin.json');

  it('carries the engine version, so the two can be told apart (docs/13 §8)', () => {
    expect(manifest.name).toBe(brand.pluginName);
    expect(manifest.version).toBe(readJson('apps/cli/package.json').version);
  });

  it('declares the four settings the mod reads, with their defaults', () => {
    const config = manifest.userConfig as Record<string, Record<string, unknown>>;
    expect(Object.keys(config).sort()).toEqual(['autoDeliver', 'openOnUrgent', 'port', 'token']);
    expect(config.port).toMatchObject({ type: 'number', default: brand.defaultPort, min: 1, max: 65535 });
    expect(config.token).toMatchObject({ type: 'string', sensitive: true });
    expect(config.token).not.toHaveProperty('default');
    expect(config.autoDeliver).toMatchObject({ type: 'boolean', default: false });
    expect(config.openOnUrgent).toMatchObject({ type: 'boolean', default: true });
    for (const field of Object.values(config)) {
      expect(typeof field.title).toBe('string');
      expect(typeof field.description).toBe('string');
    }
  });

  it('names the key as the catalog does, says autoDeliver sends by itself, and where the pane opens', () => {
    const config = manifest.userConfig as Record<string, Record<string, unknown>>;
    expect(config.token?.title).toBe('Connection key');
    expect(config.autoDeliver?.title).toBe('Send queued tasks by itself');
    expect(config.openOnUrgent?.description).toMatch(/Only where Claude Code docks a pane beside the chat/);
    expect(config.openOnUrgent?.description).toMatch(/fullscreen layout/);
  });
});

describe('[BRM-MOD] hooks.json', () => {
  const hooks = readJson('plugin/hooks/hooks.json');

  it('loads the built module', () => {
    expect(hooks.modules).toEqual(['./register.js']);
    expect(fs.existsSync(path.join(root, 'plugin/hooks/register.js'))).toBe(true);
  });

  it("carries level 1's events, matchers, timeouts and address plus `?via=plugin`, with the plugin's settings", () => {
    const level1 = hookHandler(brand.defaultPort);
    expect(level1.url).toBe(`http://127.0.0.1:${brand.defaultPort}${CLAUDE_CODE_HOOK_PATH}`);
    // Level 1's address on the plugin's port setting, marked as coming through the plugin.
    const url = `${String(level1.url).replace(`:${brand.defaultPort}/`, `:${PORT}/`)}?via=plugin`;
    expect(url).toBe(`http://127.0.0.1:${PORT}/ingest/claude-code/hooks?via=plugin`);
    const events = hooks.hooks as Record<string, unknown>;
    expect(Object.keys(events)).toEqual([...CLAUDE_CODE_HOOK_EVENTS]);
    for (const event of CLAUDE_CODE_HOOK_EVENTS) {
      expect(events[event]).toEqual([
        {
          matcher: '*',
          hooks: [
            {
              type: level1.type,
              url,
              timeout: level1.timeout,
              headers: { Authorization: `Bearer ${TOKEN}` },
            },
          ],
        },
      ]);
    }
  });
});

describe('[BRM-MOD] the MCP entry and the marketplace', () => {
  it(".mcp.json is level 2's entry with the plugin's settings and `?via=plugin`", () => {
    expect(readJson('plugin/.mcp.json')).toEqual({
      mcpServers: {
        [brand.mcpServerName]: {
          type: 'http',
          url: `http://127.0.0.1:${PORT}/mcp?via=plugin`,
          headers: { Authorization: `Bearer ${TOKEN}` },
        },
      },
    });
  });

  it('the marketplace lists the one plugin from its folder', () => {
    const market = readJson('.claude-plugin/marketplace.json');
    expect(market.name).toBe(brand.marketplaceName);
    const plugins = market.plugins as Record<string, unknown>[];
    expect(plugins).toHaveLength(1);
    expect(plugins[0]).toMatchObject({ name: brand.pluginName, source: './plugin' });
  });
});

describe('[BRM-MOD] the mod keeps to the route and to its list', () => {
  it("the mod's timings are the route's", () => {
    expect(constants.MOD_TICK_WAIT_MS).toBe(MOD_TICK_WAIT_MS);
    expect(constants.MOD_RETRY_MS).toBe(MOD_RETRY_MS);
    expect(constants.MOD_REFRESH_MS).toBe(MOD_REFRESH_MS);
    expect(constants.TOOL_TICK_MS).toBe(2000);
  });

  it("the safety belt's question keeps to its route (decision 0031 item 9)", () => {
    expect(constants.MOD_GUARD_PATH).toBe(MOD_GUARD_PATH);
    expect(constants.MOD_GUARD_WAIT_MS).toBe(GUARD_ANSWER_MS);
    expect(constants.MOD_GUARD_INPUT_MAX).toBe(MOD_GUARD_INPUT_MAX);
    expect(constants.MOD_GUARD_TEXT_MAX).toBe(GUARD_REASON_MAX);
    expect(constants.MOD_GUARD_TOOLS.join('|')).toBe(GUARD_MATCHER);
    expect([...constants.MOD_GUARD_RULES]).toEqual([...GUARD_RULES]);
    // The longest path the mod sends is the longest the route takes.
    const asked = { sessionId: 's', tool: 'Write', lang: 'en' };
    expect(ModGuardRequest.safeParse({ ...asked, filePath: 'p'.repeat(constants.MOD_GUARD_PATH_MAX) }).success).toBe(
      true,
    );
    expect(
      ModGuardRequest.safeParse({ ...asked, filePath: 'p'.repeat(constants.MOD_GUARD_PATH_MAX + 1) }).success,
    ).toBe(false);
  });

  const sources = fs
    .readdirSync(path.join(root, 'plugin/src'))
    .filter((f) => f.endsWith('.ts'))
    .map((f) => readText(`plugin/src/${f}`));
  const code = sources.join('\n');

  it('reaches no process, file, model, environment or state, and calls `$` directly', () => {
    expect(code).not.toMatch(/\$\.(process|fs|model|env|state)\b/);
    // `$` is never held in a variable or taken apart.
    expect(code).not.toMatch(/=\s*\$\s*[;,\n)]/);
    expect(code).not.toMatch(/=\s*\$\.[a-z]+\s*[;,\n)]/);
    expect(code).not.toMatch(/\}\s*=\s*\$/);
    expect(code).not.toMatch(/\bimport\s*\(/);
  });

  it('the README lists exactly the hooks and calls the source has', () => {
    const readme = readText('plugin/README.md');
    const block = readme.slice(
      readme.indexOf('<!-- mod-touches:start -->'),
      readme.indexOf('<!-- mod-touches:end -->'),
    );
    const [hooksPart = '', callsPart = ''] = block.split('Calls:');
    const listedHooks = new Set([...hooksPart.matchAll(/^- `([a-zA-Z.]+)`/gm)].map((m) => m[1]));
    const listedCalls = new Set([...callsPart.matchAll(/`\$\.([a-z]+\.[a-zA-Z]+)`/g)].map((m) => m[1]));
    const usedHooks = new Set([...code.matchAll(/\bon\(\s*'([a-zA-Z.]+)'/g)].map((m) => m[1]));
    const usedCalls = new Set([...code.matchAll(/\$\.([a-z]+\.[a-zA-Z]+)\(/g)].map((m) => m[1]));
    expect([...listedHooks].sort()).toEqual([...usedHooks].sort());
    expect([...listedCalls].sort()).toEqual([...usedCalls].sort());
    expect([...usedHooks].sort()).toEqual([
      'classic.Notification',
      'command.run',
      'session.measure',
      'session.start',
      'tool.call',
      'turn.complete',
      'ui.render',
    ]);
  });
});

describe('[BRM-MOD] the README and the English words', () => {
  it('the configure example is one JSON object of one-line strings, the port as a string', () => {
    const readme = readText('plugin/README.md');
    const example = /`(\{"port"[^`]*\})`/.exec(readme)?.[1] ?? '';
    const values = JSON.parse(example) as Record<string, unknown>;
    expect(values).toEqual({ port: '47318', token: '<connection key>' });
  });

  it('says what autoDeliver skips and that the pane shows the whole text it sends', () => {
    const readme = readText('plugin/README.md').replace(/\s+/g, ' ');
    expect(readme).toContain(
      "With `autoDeliver` on, a task's text goes to the agent without you seeing it in the pane first",
    );
    expect(readme).toContain('exactly what "Send now" sends to the agent');
  });

  it('says "pane", never "panel", in the band catalog, the README, the manifest and the skills', () => {
    const skills = fs.readdirSync(path.join(root, 'plugin/skills')).map((s) => readText(`plugin/skills/${s}/SKILL.md`));
    const texts = [
      ...Object.values(bandEn),
      readText('plugin/README.md'),
      readText('plugin/.claude-plugin/plugin.json'),
      ...skills,
    ];
    expect(texts.filter((t) => /\bpanels?\b/i.test(t))).toEqual([]);
    expect(bandEn['band.command']).toMatch(/\bpane\b/);
  });
});

describe('[BRM-MOD] the skills', () => {
  it.each(['plan', 'eksikler', 'izlenebilir'].map((s) => `${brand.cli}-${s}`))(
    '%s has a SKILL.md naming it, with a description',
    (skill) => {
      const text = readText(`plugin/skills/${skill}/SKILL.md`);
      const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
      expect(front).toMatch(new RegExp(`^name: ${skill}$`, 'm'));
      expect(front).toMatch(/^description: .{40,}$/m);
    },
  );
});
