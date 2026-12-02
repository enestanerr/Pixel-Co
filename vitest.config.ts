import { defineConfig } from 'vitest/config';

const include = [
  'packages/*/src/**/*.test.ts',
  'packages/*/test/**/*.test.ts',
  'apps/*/src/**/*.test.{ts,tsx}',
  'apps/*/test/**/*.test.ts',
  'tools/**/*.test.ts',
  'samples/*.test.ts',
  'fixtures/*.test.ts',
];
const exclude = ['**/node_modules/**', 'tools/live/**', 'apps/web/e2e/**'];
/** Load measurements (PRF-*): run alone after every other file, so no other test shares the CPU. */
const perf = ['packages/*/test/**/perf-*.test.ts'];

// `pnpm test` runs everything except live (tools/live) and browser (apps/web/e2e) tests.
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include, exclude: [...exclude, ...perf], sequence: { groupOrder: 0 } } },
      { test: { name: 'perf', include: perf, exclude, sequence: { groupOrder: 1 } } },
    ],
  },
});
