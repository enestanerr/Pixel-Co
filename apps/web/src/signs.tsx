// The signs (decision 0043). The four come from Enes's pixel symbols: a green check, a blue question
// mark, a red cross and a yellow exclamation mark, each filled in its colour inside a black outline.
// The states need three more in the same hand: a pause and an "i" cut out of a plate, and a dot. Each
// is drawn on an 8 × 8 grid and its outline is worked out from the fill, so every sign has the same
// weight. Drawn as paths, they stay sharp at any size; 16 px puts two screen pixels on one grid cell.
import { brand, type Tone } from '@seyir/core';

/** One row per string, `#` for a filled cell. */
const FILLS = {
  check: ['........', '........', '......#.', '.....##.', '.#..##..', '.####...', '..##....', '........'],
  question: ['........', '..####..', '.##..##.', '....##..', '...##...', '........', '...##...', '........'],
  cross: ['........', '........', '.##..##.', '..####..', '...##...', '..####..', '.##..##.', '........'],
  bang: ['........', '...##...', '...##...', '...##...', '...##...', '........', '...##...', '........'],
  // A yellow plate with the two bars cut out of it: the cuts become outline, so the bars are black.
  pause: ['........', '.######.', '.#.##.#.', '.#.##.#.', '.#.##.#.', '.#.##.#.', '.######.', '........'],
  dot: ['........', '........', '...##...', '..####..', '..####..', '...##...', '........', '........'],
  // A grey plate with an "i" cut out of it, for what is only so: neither good nor wanting anything.
  info: ['........', '.######.', '.##..##.', '.######.', '.##..##.', '.##..##.', '.######.', '........'],
} as const;

export type SignName = keyof typeof FILLS;

/** Each sign's fill; the four accents never change with the theme. */
const COLOUR: Record<SignName, string> = {
  check: 'var(--green)',
  question: 'var(--blue)',
  cross: 'var(--red)',
  bang: 'var(--yellow)',
  pause: 'var(--yellow)',
  dot: 'var(--blue)',
  info: '#d0d0d0',
};

/** The tone's sign: what it means is never the colour alone. */
export const TONE_SIGN: Record<Tone, SignName> = {
  good: 'check',
  bad: 'cross',
  risk: 'bang',
  wait: 'pause',
  work: 'dot',
  info: 'info',
};

/**
 * The outline of a fill: every empty cell next to a filled one, corners included. Rows of the same
 * length; a cell off the grid is empty.
 */
export function outlineOf(rows: readonly string[]): string[] {
  const filled = (x: number, y: number): boolean => rows[y]?.[x] === '#';
  return rows.map((row, y) =>
    [...row]
      .map((cell, x) => {
        if (cell === '#') return '.';
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) if (filled(x + dx, y + dy)) return '#';
        }
        return '.';
      })
      .join(''),
  );
}

/** The grid as one path: a rectangle for each run of `mark` cells in a row. */
export function pathOf(rows: readonly string[], mark = '#'): string {
  const out: string[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== mark) {
        x += 1;
        continue;
      }
      const start = x;
      while (row[x] === mark) x += 1;
      out.push(`M${start} ${y}h${x - start}v1h-${x - start}z`);
    }
  });
  return out.join('');
}

const PATHS = Object.fromEntries(
  Object.entries(FILLS).map(([name, rows]) => [name, { fill: pathOf(rows), line: pathOf(outlineOf(rows)) }]),
) as Record<SignName, { fill: string; line: string }>;

/** A sign, decorative unless a label is given; then it is read out as an image with that name. */
export function Sign({
  name,
  label,
  size = 16,
  className = '',
}: {
  name: SignName;
  label?: string;
  size?: number;
  className?: string;
}) {
  const svg = (
    <svg
      viewBox="0 0 8 8"
      width={size}
      height={size}
      className={`sign ${label === undefined ? className : ''}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name].line} fill="var(--sign-line)" />
      <path d={PATHS[name].fill} fill={COLOUR[name]} />
    </svg>
  );
  if (label === undefined) return svg;
  return (
    <span role="img" aria-label={label} className={`inline-flex shrink-0 ${className}`}>
      {svg}
    </span>
  );
}

/**
 * The logo (decision 0043): a pixel tower whose four windows are lit in the four colours, zigzagging
 * like the lift between the floors. Its frame takes the text colour, black on white and white on black.
 */
const TOWER = [
  '....##....',
  '##########',
  '#........#',
  '#.gg.....#',
  '#.gg.....#',
  '#.....bb.#',
  '#.....bb.#',
  '#.yy.....#',
  '#.yy.....#',
  '#.....rr.#',
  '#.....rr.#',
  '#........#',
  '#...##...#',
  '##########',
] as const;

const TOWER_PATHS = {
  frame: pathOf(TOWER, '#'),
  g: pathOf(TOWER, 'g'),
  b: pathOf(TOWER, 'b'),
  y: pathOf(TOWER, 'y'),
  r: pathOf(TOWER, 'r'),
};

/** The tower alone, two screen pixels to a cell at its usual height. */
export function TowerMark({ height = 28 }: { height?: number }) {
  return (
    <svg
      viewBox="0 0 10 14"
      height={height}
      width={(height * 10) / 14}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <path d={TOWER_PATHS.frame} fill="currentColor" />
      <path d={TOWER_PATHS.g} fill="var(--green)" />
      <path d={TOWER_PATHS.b} fill="var(--blue)" />
      <path d={TOWER_PATHS.y} fill="var(--yellow)" />
      <path d={TOWER_PATHS.r} fill="var(--red)" />
    </svg>
  );
}

/** The tower and the name in the building's face. */
export function Logo() {
  return (
    <span className="logo">
      <TowerMark />
      <span className="logo-word">{brand.name}</span>
    </span>
  );
}
