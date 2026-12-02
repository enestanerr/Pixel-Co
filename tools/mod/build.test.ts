// group: BRM-MOD
// The mod's module in the tree is a fresh build of its sources (decision 0029 item 12): one
// readable ES module, no imports left, no `import()` (a module holding one does not load), no zod,
// the plugin's version written in, and only `register` exported.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPlugin, PLUGIN_OUTPUT, pluginVersion } from '../build-plugin.ts';

const lf = (text: string) => text.replace(/\r\n/g, '\n');

describe('[BRM-MOD] plugin/hooks/register.js', () => {
  it('equals a fresh build of plugin/src (run `node tools/build-plugin.ts` after a change)', async () => {
    const built = await buildPlugin();
    expect(lf(fs.readFileSync(PLUGIN_OUTPUT, 'utf8'))).toBe(lf(built));
  });

  it('is one readable module that imports nothing and exports register alone', () => {
    const code = lf(fs.readFileSync(PLUGIN_OUTPUT, 'utf8'));
    expect(code.startsWith('// Generated from plugin/src by `node tools/build-plugin.ts`')).toBe(true);
    expect(code).not.toMatch(/^\s*import\s/m);
    expect(code).not.toMatch(/\bimport\s*\(/);
    expect(code).not.toMatch(/\brequire\s*\(/);
    expect(code).not.toMatch(/\bzod\b/);
    expect([...code.matchAll(/^export\s.*$/gm)].map((m) => m[0])).toEqual(['export { register };']);
    expect(code.split('\n').length).toBeGreaterThan(100);
  });

  it("carries the plugin's version, in the header and as the version each tick sends", () => {
    const code = fs.readFileSync(PLUGIN_OUTPUT, 'utf8');
    const version = pluginVersion();
    expect(code).toContain(`(plugin version ${version})`);
    expect(code).not.toContain('__PLUGIN_VERSION__');
    expect(code).toContain(`version: ${JSON.stringify(version)}`);
  });
});
