// Languages by extension or file name (docs/10 §3). `full` means the map reads the code itself:
// imports, environment variables and, from A6 on, the detectors; any other code language is
// counted and its libraries are listed, and the coverage line says so (docs/10 §10).
import type { LanguageSupport } from '@seyir/core';

export type Grammar = 'python' | 'javascript' | 'typescript' | 'tsx';

export interface LanguageInfo {
  /** Programming code: it counts in the coverage line. Markup, data and prose do not. */
  code: boolean;
  support: LanguageSupport;
  grammar?: Grammar;
}

export const LANGUAGES: Readonly<Record<string, LanguageInfo>> = {
  python: { code: true, support: 'full', grammar: 'python' },
  javascript: { code: true, support: 'full', grammar: 'javascript' },
  typescript: { code: true, support: 'full', grammar: 'typescript' },
  sql: { code: true, support: 'inventory-only' },
  prisma: { code: true, support: 'inventory-only' },
  go: { code: true, support: 'inventory-only' },
  rust: { code: true, support: 'inventory-only' },
  java: { code: true, support: 'inventory-only' },
  kotlin: { code: true, support: 'inventory-only' },
  csharp: { code: true, support: 'inventory-only' },
  ruby: { code: true, support: 'inventory-only' },
  php: { code: true, support: 'inventory-only' },
  swift: { code: true, support: 'inventory-only' },
  c: { code: true, support: 'inventory-only' },
  cpp: { code: true, support: 'inventory-only' },
  scala: { code: true, support: 'inventory-only' },
  dart: { code: true, support: 'inventory-only' },
  elixir: { code: true, support: 'inventory-only' },
  lua: { code: true, support: 'inventory-only' },
  shell: { code: true, support: 'inventory-only' },
  powershell: { code: true, support: 'inventory-only' },
  vue: { code: true, support: 'inventory-only' },
  svelte: { code: true, support: 'inventory-only' },
  astro: { code: true, support: 'inventory-only' },
  notebook: { code: true, support: 'inventory-only' },
  html: { code: false, support: 'inventory-only' },
  css: { code: false, support: 'inventory-only' },
  markdown: { code: false, support: 'inventory-only' },
  json: { code: false, support: 'inventory-only' },
  yaml: { code: false, support: 'inventory-only' },
  toml: { code: false, support: 'inventory-only' },
  xml: { code: false, support: 'inventory-only' },
  text: { code: false, support: 'inventory-only' },
  dockerfile: { code: false, support: 'inventory-only' },
  makefile: { code: false, support: 'inventory-only' },
  ini: { code: false, support: 'inventory-only' },
  csv: { code: false, support: 'inventory-only' },
  env: { code: false, support: 'inventory-only' },
  other: { code: false, support: 'inventory-only' },
};

const BY_EXT: Readonly<Record<string, string>> = {
  py: 'python',
  pyi: 'python',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  sql: 'sql',
  prisma: 'prisma',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  scala: 'scala',
  dart: 'dart',
  ex: 'elixir',
  exs: 'elixir',
  lua: 'lua',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  ipynb: 'notebook',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  md: 'markdown',
  mdx: 'markdown',
  rst: 'markdown',
  json: 'json',
  jsonc: 'json',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  csproj: 'xml',
  txt: 'text',
  ini: 'ini',
  cfg: 'ini',
  csv: 'csv',
};

const BY_NAME: Readonly<Record<string, string>> = {
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  gnumakefile: 'makefile',
  pipfile: 'toml',
  gemfile: 'ruby',
  rakefile: 'ruby',
};

/** The language of a project-relative path. A `.env` file is its own kind, never parsed as code. */
export function languageOf(rel: string): string {
  const name = rel.slice(rel.lastIndexOf('/') + 1).toLowerCase();
  if (/^\.env(\.|$)/.test(name)) return 'env';
  const byName = BY_NAME[name] ?? (name.startsWith('dockerfile.') ? 'dockerfile' : undefined);
  if (byName) return byName;
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return 'other';
  return BY_EXT[name.slice(dot + 1)] ?? 'other';
}

/** The grammar for a file of a fully read language; `.tsx` has its own. */
export function grammarOf(rel: string, lang: string): Grammar | undefined {
  const g = LANGUAGES[lang]?.grammar;
  if (g === 'typescript' && rel.toLowerCase().endsWith('.tsx')) return 'tsx';
  return g;
}

/** Extensions that are binary whatever their bytes say; others are sniffed. */
const BINARY_EXT = new Set(
  (
    'png jpg jpeg gif webp avif ico bmp tif tiff psd heic icns woff woff2 ttf otf eot mp3 mp4 m4a wav ogg ' +
    'webm mov avi mkv flac pdf zip gz tgz bz2 xz 7z rar jar war ear class so dll dylib exe bin o a lib ' +
    'pyc pyo whl wasm sqlite sqlite3 db mdb parquet pkl pickle npy npz onnx pt pth h5 dmg iso apk ipa'
  ).split(' '),
);

/** Picture, font and media files: what a page shows, not code. */
const ASSET_EXT = new Set(
  'png jpg jpeg gif webp avif ico bmp svg tif tiff woff woff2 ttf otf eot mp3 mp4 m4a wav ogg webm mov'.split(' '),
);

const extOf = (rel: string): string => {
  const name = rel.slice(rel.lastIndexOf('/') + 1).toLowerCase();
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1);
};

export const isBinaryByName = (rel: string): boolean => BINARY_EXT.has(extOf(rel));
export const isAsset = (rel: string): boolean => ASSET_EXT.has(extOf(rel));

/** How much of a file is looked at to tell text from binary. */
export const SNIFF_BYTES = 8000;

/** A NUL byte in the head means binary, as git decides. */
export function looksBinary(head: Uint8Array): boolean {
  const n = Math.min(head.length, SNIFF_BYTES);
  for (let i = 0; i < n; i++) if (head[i] === 0) return true;
  return false;
}
