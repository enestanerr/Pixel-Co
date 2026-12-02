// Placeholder filling, apart from the catalogs: the mod (plugin/) embeds the band catalog and this
// file alone, so its single module does not carry every catalog (docs/13 §2, decision 0029).

export type MessageParams = Readonly<Record<string, string | number>>;

const PLACEHOLDER = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;

/** Placeholder names in a template, sorted and unique. */
export function placeholders(template: string): string[] {
  const names = new Set<string>();
  for (const m of template.matchAll(PLACEHOLDER)) {
    if (m[1] !== undefined) names.add(m[1]);
  }
  return [...names].sort();
}

/** Fills {name} placeholders. A missing parameter leaves the placeholder visible. */
export function format(template: string, params: MessageParams = {}): string {
  return template.replace(PLACEHOLDER, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : String(value);
  });
}
