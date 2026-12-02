// The building's small hand-drawn pieces (decision 0035): the bubble over the agent's head and its
// icons. Each icon is a 7×7 grid of pixels, drawn as SVG squares so it stays sharp at any scale.
import type { CSSProperties } from 'react';
import type { Fx } from './motion.ts';
import type { Bubble } from './scene-model.ts';

const ICONS: Record<Bubble, readonly string[]> = {
  look: ['.###...', '#...#..', '#...#..', '#...#..', '.###...', '....##.', '.....##'],
  build: ['.......', '###.###', '###.###', '.......', '#.###.#', '#.###.#', '.......'],
  test: ['..###..', '...#...', '...#...', '..#.#..', '.#...#.', '#######', '#######'],
  fix: ['.##.##.', '.#...#.', '.##.##.', '..###..', '...#...', '...#...', '...#...'],
  ship: ['...#...', '..###..', '.#.#.#.', '...#...', '#######', '#.....#', '#######'],
  permission: ['...#...', '..###..', '..###..', '...#...', '...#...', '.......', '...#...'],
  turn: ['.......', '.......', '.......', '.#.#.#.', '.......', '.......', '.......'],
  error: ['#.....#', '.#...#.', '..#.#..', '...#...', '..#.#..', '.#...#.', '#.....#'],
  quiet: ['#######', '.#...#.', '..#.#..', '...#...', '..#.#..', '.#...#.', '#######'],
};

/** The bubble's fill and the icon's colour; the attention ones take the page's meaning colours. */
const TONES: Record<Bubble, { fill: string; ink: string }> = {
  look: { fill: '#fffaf0', ink: '#1b2147' },
  build: { fill: '#fffaf0', ink: '#1b2147' },
  test: { fill: '#fffaf0', ink: '#1b2147' },
  fix: { fill: '#fffaf0', ink: '#1b2147' },
  ship: { fill: '#fffaf0', ink: '#1b2147' },
  quiet: { fill: '#fffaf0', ink: '#1b2147' },
  permission: { fill: '#f5b83d', ink: '#2a1a00' },
  turn: { fill: '#6fd394', ink: '#0c2a17' },
  error: { fill: '#e5484d', ink: '#ffffff' },
};

/** Bubble size in art pixels: an 11×11 body with a 1-pixel outline and a 2-row tail. */
export const BUBBLE_W = 11;
export const BUBBLE_H = 13;

/**
 * The bubble with its top-left at (x, y) in art pixels; `size` art pixels make one of its own, so at 2
 * it reads at a glance beside people drawn at half size.
 */
export function BubbleIcon({
  bubble,
  x,
  y,
  size = 1,
  className = '',
}: {
  bubble: Bubble;
  x: number;
  y: number;
  size?: number;
  className?: string;
}) {
  const { fill, ink } = TONES[bubble];
  const cells: Array<[number, number]> = [];
  ICONS[bubble].forEach((row, r) => {
    for (let c = 0; c < row.length; c++) if (row[c] === '#') cells.push([c + 2, r + 2]);
  });
  return (
    <svg
      aria-hidden="true"
      className={`pixel-art absolute ${className}`}
      width={BUBBLE_W * size}
      height={BUBBLE_H * size}
      viewBox={`0 0 ${BUBBLE_W} ${BUBBLE_H}`}
      shapeRendering="crispEdges"
      style={{ left: x, top: y }}
      data-testid="building-bubble"
      data-bubble={bubble}
    >
      {/* The outline with its corners cut, the body, and the tail under the left half. */}
      <rect x={1} y={0} width={9} height={1} fill="#1b2147" />
      <rect x={1} y={10} width={9} height={1} fill="#1b2147" />
      <rect x={0} y={1} width={1} height={9} fill="#1b2147" />
      <rect x={10} y={1} width={1} height={9} fill="#1b2147" />
      <rect x={1} y={1} width={9} height={9} fill={fill} />
      <rect x={3} y={10} width={2} height={1} fill={fill} />
      <rect x={2} y={10} width={1} height={2} fill="#1b2147" />
      <rect x={5} y={10} width={1} height={1} fill="#1b2147" />
      <rect x={3} y={11} width={2} height={1} fill="#1b2147" />
      <rect x={2} y={12} width={1} height={1} fill="#1b2147" />
      {cells.map(([cx, cy]) => (
        <rect key={`${cx}-${cy}`} x={cx} y={cy} width={1} height={1} fill={ink} />
      ))}
    </svg>
  );
}

// The cartoon touches round the agent (decision 0039). Each piece is a tiny grid: `#` takes the
// piece's own colour, the other letters the shared ones below, `.` is empty. They move by CSS
// (styles.css, `toon-*`), stepped and in whole art pixels, and are not drawn when less motion is
// asked for.
const INK = '#1b2147';
const SHARED: Record<string, string> = {
  k: INK,
  o: '#fffaf0',
  d: '#7cc8ff',
  w: '#ffffff',
  g: '#d5d9ec',
  y: '#ffd94a',
  b: '#d6ecff',
};

const PIECES = {
  open: ['.##', '.#.', '#..', '.#.', '.##'],
  close: ['##.', '.#.', '..#', '.#.', '##.'],
  slash: ['..#', '..#', '.#.', '#..', '#..'],
  page: ['oooo', 'okko', 'oooo', 'okko', 'oooo'],
  drop: ['.k.', 'kdk', 'kwk', '.k.'],
  puff: ['.kk.', 'kggk', 'kggk', '.kk.'],
  star: ['..y..', '..y..', 'yyyyy', '..y..', '..y..'],
  bit: ['##', '##'],
  dot: ['k'],
  zed: ['kkkkkk', 'kwwwwk', 'kkkwkk', '.kwkk.', 'kkwkkk', 'kwwwwk', 'kkkkkk'],
  cloud: ['.....wwww.......', '...wwwwwwwww.ww.', '.wwwwwwwwwwwwwww', 'wwwwwwwwwwwwwwww', '.bbbbbbbbbbbbbb.'],
} as const;
type Piece = keyof typeof PIECES;

function Bit({
  piece,
  colour = INK,
  size = 1,
  className,
  style,
}: {
  piece: Piece;
  colour?: string;
  size?: number;
  className: string;
  style?: CSSProperties;
}) {
  const rows = PIECES[piece];
  const w = Math.max(...rows.map((r) => r.length));
  const cells: Array<{ x: number; y: number; fill: string | undefined }> = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch && ch !== '.') cells.push({ x, y, fill: ch === '#' ? colour : SHARED[ch] });
    }
  });
  return (
    <svg
      aria-hidden="true"
      className={`toon absolute ${className}`}
      width={w * size}
      height={rows.length * size}
      viewBox={`0 0 ${w} ${rows.length}`}
      shapeRendering="crispEdges"
      style={style}
    >
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill={c.fill} />
      ))}
    </svg>
  );
}

const CODE: ReadonlyArray<[Piece, string]> = [
  ['open', '#1fb6e0'],
  ['slash', '#e0389e'],
  ['close', '#4caf22'],
];
const CONFETTI: ReadonlyArray<[number, number, string]> = [
  [-10, -6, '#ff8ad8'],
  [10, -7, '#7ee8ff'],
  [-6, -11, '#ffd94a'],
  [6, -12, '#b6f36b'],
  [-13, -1, '#ffd94a'],
  [13, -2, '#ff8ad8'],
  [-2, -14, '#7ee8ff'],
  [3, -9, '#ffffff'],
];

/**
 * One cartoon touch with (x, y) at the top of the agent's head, in art pixels; `facing` is the side its
 * desk is on. Purely a picture: hidden from screen readers, which hear the same thing from the guide.
 */
export function Effect({ fx, x, y, facing }: { fx: Fx; x: number; y: number; facing: 1 | -1 }) {
  const at = (dx: number, dy: number, delay = 0): CSSProperties => ({
    left: x + dx,
    top: y + dy,
    animationDelay: delay ? `${delay}s` : undefined,
  });
  // Drawn at the bubble's size (two art pixels to one of their own), so they read beside it.
  const s = 2;
  const desk = x + facing * 12;
  return (
    <span aria-hidden="true" className="pointer-events-none" data-testid="building-fx" data-fx={fx}>
      {fx === 'code' &&
        CODE.map(([piece, colour], i) => (
          <Bit
            key={piece}
            piece={piece}
            colour={colour}
            size={s}
            className="toon-rise"
            style={at(desk - x + (i - 1) * 7 - 3, 4, i * 0.5)}
          />
        ))}
      {fx === 'read' &&
        [0, 1].map((i) => (
          <Bit key={i} piece="page" size={s} className="toon-rise" style={at(desk - x - 4 + i * 9, 4, i * 0.75)} />
        ))}
      {fx === 'sweat' && (
        <>
          <Bit piece="drop" size={s} className="toon-drip" style={at(7, 0)} />
          <Bit piece="drop" size={s} className="toon-drip" style={at(-13, 3, 0.6)} />
        </>
      )}
      {fx === 'cheer' && (
        <>
          {CONFETTI.map(([dx, dy, colour], i) => (
            <Bit
              key={`${dx}-${dy}`}
              piece="bit"
              colour={colour}
              size={s}
              className="toon-burst"
              style={{
                ...at(-2, 0, i * 0.04),
                ['--dx' as string]: `${dx * 1.5}px`,
                ['--dy' as string]: `${dy * 1.5}px`,
              }}
            />
          ))}
          <Bit piece="star" size={s} className="toon-twinkle" style={at(-22, -6)} />
          <Bit piece="star" size={s} className="toon-twinkle" style={at(12, 2, 0.6)} />
        </>
      )}
      {fx === 'smoke' && (
        <>
          <Bit piece="puff" size={s} className="toon-puff" style={at(-12, -6)} />
          <Bit piece="puff" size={s} className="toon-puff" style={at(4, -6, 0.7)} />
        </>
      )}
      {fx === 'wait' &&
        [0, 1, 2].map((i) => (
          <Bit key={i} piece="dot" size={s} className="toon-dot" style={at(-17 + i * 4, 6, i * 0.4)} />
        ))}
    </span>
  );
}

/**
 * Two Z's rising from someone asleep at a desk (decision 0040), with (x, y) at the top of their head.
 * A picture only: the floor's link already says whether it was worked on lately.
 */
export function Snore({ x, y }: { x: number; y: number }) {
  return (
    <span aria-hidden="true" className="pointer-events-none" data-testid="building-snore">
      {[0, 1].map((i) => (
        <Bit
          key={i}
          piece="zed"
          className="toon-rise"
          style={{ left: x + i * 6, top: y - 6 - i * 4, animationDelay: i ? `${i * 0.75}s` : undefined }}
        />
      ))}
    </span>
  );
}

/** A pixel cloud drifting across the sky band, drawn at `size` screen pixels per art pixel. */
export function Cloud({ top, size, delay, slow }: { top: number; size: number; delay: number; slow: boolean }) {
  return (
    <Bit
      piece="cloud"
      size={size}
      className={slow ? 'toon-drift toon-drift-slow' : 'toon-drift'}
      style={{ top, animationDelay: `${delay}s` }}
    />
  );
}
