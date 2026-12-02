// Builds the mod (decision 0029 item 15): plugin/src/register.ts and the part of core it embeds
// (`@seyir/core/band`) into one readable ES module, plugin/hooks/register.js, which the plugin
// ships as it is. Run `node tools/build-plugin.ts` after a change under plugin/src or in the band
// files; tools/mod/build.test.ts fails while the file in the tree differs from a fresh build.
import fs from 'node:fs';
import path from 'node:path';
import { rolldown } from 'rolldown';
import { root } from './lib.ts';

export const PLUGIN_ENTRY = path.join(root, 'plugin', 'src', 'register.ts');
export const PLUGIN_OUTPUT = path.join(root, 'plugin', 'hooks', 'register.js');
const MANIFEST = path.join(root, 'plugin', '.claude-plugin', 'plugin.json');

/** The version in plugin.json, which the build writes into the module. */
export function pluginVersion(): string {
  const manifest: unknown = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const version = (manifest as { version?: unknown }).version;
  if (typeof version !== 'string' || version === '') throw new Error(`${MANIFEST}: no version`);
  return version;
}

/** The module's text, built in memory; nothing is written. */
export async function buildPlugin(): Promise<string> {
  const version = pluginVersion();
  const bundle = await rolldown({
    input: PLUGIN_ENTRY,
    cwd: root,
    platform: 'neutral',
    tsconfig: false,
    transform: { define: { __PLUGIN_VERSION__: JSON.stringify(version) } },
  });
  try {
    const { output } = await bundle.generate({
      format: 'es',
      minify: false,
      comments: true,
      banner: [
        `// Generated from plugin/src by \`node tools/build-plugin.ts\` (plugin version ${version}).`,
        '// Do not edit: change plugin/src or packages/core/src/band and build again.',
      ].join('\n'),
    });
    const chunk = output.find((o) => o.type === 'chunk');
    if (chunk === undefined) throw new Error('rolldown produced no chunk');
    return chunk.code.endsWith('\n') ? chunk.code : `${chunk.code}\n`;
  } finally {
    await bundle.close();
  }
}

async function main(): Promise<number> {
  const code = await buildPlugin();
  fs.writeFileSync(PLUGIN_OUTPUT, code);
  process.stdout.write(`${path.relative(root, PLUGIN_OUTPUT)}: ${code.length} characters\n`);
  return 0;
}

if (import.meta.main) process.exitCode = await main();
