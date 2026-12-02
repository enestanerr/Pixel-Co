// The building's pictures (decision 0035), bundled with the page: nothing is loaded from outside.
// Each was drawn by an image model, put on a pixel grid by tools/pixel-art.ts and is listed with
// its size in art-sizes.ts; the prompts are in art/SOURCES.md.
const ART = import.meta.glob<string>('./art/**/*.png', { eager: true, import: 'default', query: '?url' });

/** The address of a picture by its key (`roof`, `test`, `people/hijab-type`). */
export const art = (key: string): string | undefined => ART[`./art/${key}.png`];

/** The agent is always drawn as the same person; helpers and workers come from the rest. */
export const AGENT = 'hoodie';
export const CAST = ['hijab', 'beard', 'braids', 'moustache', 'punk', 'gran', 'wheels'] as const;

/** The same person for the same helper every time it is drawn. */
export function castOf(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return CAST[h % CAST.length] ?? 'hijab';
}
