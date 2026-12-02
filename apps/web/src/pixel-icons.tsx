// The rail's signs (decision 0037): each page's icon drawn on a 12 × 12 grid of whole pixels, two
// screen pixels to one, in the building's hand. Drawn here as paths, so they take the text colour
// and stay sharp; never the only sign of a page, its name is always beside it or in its label.

/** One row per string, `#` for a filled pixel. */
const GRIDS = {
  projects: [
    '............',
    '.####.......',
    '.#..#######.',
    '.#........#.',
    '.##########.',
    '.#........#.',
    '.#........#.',
    '.#........#.',
    '.#........#.',
    '.##########.',
    '............',
    '............',
  ],
  workshop: [
    '....####....',
    '....#..#....',
    '.##########.',
    '.#........#.',
    '.#.##..##.#.',
    '.#........#.',
    '.#.##..##.#.',
    '.#........#.',
    '.#.##..##.#.',
    '.#........#.',
    '.#...##...#.',
    '############',
  ],
  map: [
    '............',
    '....####....',
    '...#....#...',
    '..#..##..#..',
    '..#.#..#.#..',
    '..#..##..#..',
    '...#....#...',
    '...#....#...',
    '....#..#....',
    '.....##.....',
    '..########..',
    '............',
  ],
  health: [
    '............',
    '............',
    '..##....##..',
    '.#..#..#..#.',
    '.#...##...#.',
    '.#........#.',
    '..#......#..',
    '...#....#...',
    '....#..#....',
    '.....##.....',
    '............',
    '............',
  ],
  preview: [
    '............',
    '############',
    '#..........#',
    '#...#......#',
    '#...##.....#',
    '#...###....#',
    '#...##.....#',
    '#...#......#',
    '#..........#',
    '############',
    '.....##.....',
    '...######...',
  ],
  history: [
    '....####....',
    '..##....##..',
    '.#........#.',
    '.#...#....#.',
    '#....#.....#',
    '#....#.....#',
    '#....####..#',
    '#..........#',
    '.#........#.',
    '.#........#.',
    '..##....##..',
    '....####....',
  ],
  connection: [
    '...#....#...',
    '...#....#...',
    '..########..',
    '..#......#..',
    '..#......#..',
    '...#....#...',
    '....####....',
    '.....##.....',
    '.....##.....',
    '......#.....',
    '......##....',
    '.......###..',
  ],
  play: [
    '............',
    '..##........',
    '..####......',
    '..######....',
    '..########..',
    '..#########.',
    '..#########.',
    '..########..',
    '..######....',
    '..####......',
    '..##........',
    '............',
  ],
  pause: [
    '............',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '..###..###..',
    '............',
  ],
} as const;

export type IconName = keyof typeof GRIDS;

/** The grid as one path: a rectangle for each run of filled pixels in a row. */
function pathOf(rows: readonly string[]): string {
  const out: string[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== '#') {
        x += 1;
        continue;
      }
      const start = x;
      while (row[x] === '#') x += 1;
      out.push(`M${start} ${y}h${x - start}v1h-${x - start}z`);
    }
  });
  return out.join('');
}

const PATHS = Object.fromEntries(Object.entries(GRIDS).map(([k, rows]) => [k, pathOf(rows)])) as Record<
  IconName,
  string
>;

/** A page's sign, decorative: the page's name is said beside it or in its link's label. */
export function PixelIcon({ name, className = '' }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 12 12"
      width={24}
      height={24}
      className={`shrink-0 ${className}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} fill="currentColor" />
    </svg>
  );
}
