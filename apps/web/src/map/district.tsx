// The map as a pixel city (decision 0043, R3): each layer is a district with its own pixel sign, and
// its files stand in it as blocks, one block a file, so a glance shows which part of the project is
// big and which is small without reading a number. While the agent works in a district its blocks
// light up in turn, blue for reading and yellow for writing, and its face stands at the corner; the
// words for all of it stay beside the picture (the heat mark, the counts), so nothing rests on the
// picture alone.
import type { LayerId } from '@seyir/core';
import { pathOf } from '../signs.tsx';

/** Blocks a district shows; a bigger layer's count is said in words beside them. */
export const MAX_BLOCKS = 40;

/** A layer's sign, 8 × 8 cells: `#` the ink outline, letters the sparse accents. */
export const LAYER_ICONS: Readonly<Record<LayerId, readonly string[]>> = {
  frontend: ['########', '#bbbbbb#', '########', '#......#', '#.gg...#', '#.gg.yy#', '#......#', '########'],
  api: ['..#..#..', '..#..#..', '.######.', '.#bbbb#.', '.#bbbb#.', '..####..', '...##...', '...##...'],
  service: ['...##...', '.######.', '.##..##.', '###yy###', '###yy###', '.##..##.', '.######.', '...##...'],
  data: ['.######.', '#bbbbbb#', '.######.', '#......#', '.######.', '#......#', '#......#', '.######.'],
  ai: ['.#.##.#.', '########', '.#....#.', '##.gg.##', '##.gg.##', '.#....#.', '########', '.#.##.#.'],
  external: ['........', '...###..', '..#bbb#.', '.##bbbb#', '#bbbbbb#', '#bbbbbb#', '.######.', '........'],
  test: ['########', '#......#', '#....g.#', '#...gg.#', '#g.gg..#', '#ggg...#', '#.g....#', '########'],
  config: ['.#....#.', '.#..#.#.', 'yyy.#.#.', '.#..#yyy', '.#.yyy#.', '.#..#.#.', '.#..#.#.', '........'],
  docs: ['######..', '#....##.', '#.##..##', '#......#', '#.####.#', '#......#', '#.###..#', '########'],
  tooling: ['.....##.', '....#..#', '....#.#.', '...###..', '..#y#...', '.#y#....', '#y#.....', '.#......'],
};

const ACCENTS = [
  ['g', 'var(--green)'],
  ['b', 'var(--blue)'],
  ['y', 'var(--yellow)'],
  ['r', 'var(--red)'],
] as const;

/** A layer's pixel sign, in ink with its accent; decorative, the name beside it says the layer. */
export function DistrictIcon({ layer, size = 24 }: { layer: LayerId; size?: number }) {
  const rows = LAYER_ICONS[layer];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 8 8"
      shapeRendering="crispEdges"
      className="shrink-0"
      aria-hidden="true"
      focusable="false"
    >
      <path d={pathOf(rows)} fill="currentColor" />
      {ACCENTS.map(([mark, colour]) => {
        const d = pathOf(rows, mark);
        return d === '' ? null : <path key={mark} d={d} fill={colour} />;
      })}
    </svg>
  );
}

/** How many blocks a layer of `files` files stands as. */
export function blocksOf(files: number): number {
  return Math.max(0, Math.min(MAX_BLOCKS, Math.floor(files)));
}

/** The district's blocks, one a file; each carries its place so the light runs across them in turn. */
export function Blocks({ files }: { files: number }) {
  const n = blocksOf(files);
  if (n === 0) return null;
  return (
    <span className="district-blocks" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks of one count, never reordered
        <i key={i} style={{ animationDelay: `${(i % 12) * 70}ms` }} />
      ))}
    </span>
  );
}
