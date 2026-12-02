// Package boundaries (docs/04 §3). Runs in `pnpm check` (BRM-MIMARI).
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-unresolvable-import',
      comment:
        'An undeclared workspace package does not resolve under pnpm; that is a boundary breach too. ' +
        'claude-code is the module Claude Code itself gives a mod and its tests (plugin/test, decision 0029).',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true, pathNot: '^claude-code(/|$)' },
    },
    {
      name: 'core-imports-no-workspace-package',
      comment: 'İ-11: core is pure and imports no other workspace package',
      severity: 'error',
      from: { path: '^packages/core/' },
      to: { path: '^(packages/(adapters|mapper|engine)|apps|plugin)/' },
    },
    {
      name: 'core-imports-no-node-builtin',
      comment: 'İ-11: core runs in the engine, the mod and tests; no node built-ins',
      severity: 'error',
      from: { path: '^packages/core/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'adapters-import-only-core',
      comment: 'İ-10',
      severity: 'error',
      from: { path: '^packages/adapters/' },
      to: { path: '^(packages/(mapper|engine)|apps|plugin)/' },
    },
    {
      name: 'mapper-imports-only-core',
      severity: 'error',
      from: { path: '^packages/mapper/' },
      to: { path: '^(packages/(adapters|engine)|apps|plugin)/' },
    },
    {
      name: 'engine-imports-no-app',
      severity: 'error',
      from: { path: '^packages/engine/' },
      to: { path: '^(apps|plugin)/' },
    },
    {
      name: 'apps-import-only-engine-and-core',
      severity: 'error',
      from: { path: '^apps/' },
      to: { path: '^packages/(adapters|mapper)/' },
    },
    {
      name: 'web-imports-no-engine',
      comment: 'The UI talks to the engine over the API only',
      severity: 'error',
      from: { path: '^apps/web/' },
      to: { path: '^packages/engine/' },
    },
    {
      name: 'plugin-imports-only-core',
      severity: 'error',
      from: { path: '^plugin/' },
      to: { path: '^(packages/(adapters|mapper|engine)|apps)/' },
    },
    {
      name: 'apps-import-no-other-app',
      comment: 'An app reaches another only through the engine API, never by a relative import',
      severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: '^apps/', pathNot: '^apps/$1/' },
    },
    {
      name: 'network-only-in-engine',
      comment: 'İ-01: only the engine opens sockets or speaks HTTP (its server and the Registry port)',
      severity: 'error',
      from: { path: '^(packages/(core|adapters|mapper)|apps|plugin)/' },
      to: {
        path: '^(node:)?(http|https|http2|net|tls|dgram|dns)$|(^|/)node_modules/(hono|@hono/[^/]+|ws|undici|node-fetch|axios|got|ky)/',
      },
    },
    {
      name: 'no-model-library',
      comment: 'İ-02: the product spends no model tokens, so no model client library anywhere',
      severity: 'error',
      from: {},
      to: {
        path: '(^|/)node_modules/(@anthropic-ai/[^/]+|openai|@openai/[^/]+|@google/(genai|generative-ai)|@ai-sdk/[^/]+|ai|langchain|@langchain/[^/]+|ollama|cohere-ai|@mistralai/[^/]+|groq-sdk|replicate)/',
      },
    },
    {
      name: 'nothing-imports-reference',
      comment: 'reference/ is moved, never imported',
      severity: 'error',
      from: {},
      to: { path: '^reference/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(node_modules|dist)/' },
    parser: 'swc',
    preserveSymlinks: false,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'default'],
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.json'],
    },
  },
};
