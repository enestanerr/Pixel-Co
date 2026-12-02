// Speech bubbles over the building (decision 0043): who is doing what, said over their heads in the
// engine's own sentence. Drawn in screen pixels over the scaled picture, so the words stay sharp and
// the same size whatever the building's scale; framed in black with a stepped pixel tail, like the
// signs. Decorative for screen readers: the crew list beside the building says the same in words.
import { Sign, type SignName } from '../signs.tsx';
import type { Bubble } from './scene-model.ts';

/** The sign a waiting agent's bubble starts with; at work the sentence says it alone. */
const WAIT_SIGN: Partial<Record<Bubble, SignName>> = {
  permission: 'pause',
  turn: 'check',
  error: 'cross',
  quiet: 'info',
};

/** The tail: 2 px cells, black outline and white inside; its top row opens the bubble's frame. */
const TAIL = ['#oo#', '#o#.', '##..'];

function Tail() {
  const cells = (mark: string) =>
    TAIL.flatMap((row, y) => [...row].map((c, x) => (c === mark ? `M${x} ${y}h1v1h-1z` : ''))).join('');
  return (
    <svg className="speech-tail" width={8} height={6} viewBox="0 0 4 3" shapeRendering="crispEdges" aria-hidden="true">
      <path d={cells('#')} fill="#0b0b0b" />
      <path d={cells('o')} fill="#ffffff" />
    </svg>
  );
}

/**
 * One bubble, its tail's tip at (x, y) in the box's pixels. Near the box's right edge it opens to
 * the left, so it never runs off the picture.
 */
export function Speech({
  x,
  y,
  text,
  bubble,
  boxW,
  pop,
  testId,
}: {
  x: number;
  y: number;
  text: string;
  bubble: Bubble | undefined;
  boxW: number;
  pop: boolean;
  testId: string;
}) {
  const left = x > boxW - 240;
  const sign = bubble ? WAIT_SIGN[bubble] : undefined;
  return (
    <span
      className={`speech${left ? ' speech-left' : ''}${pop ? ' speech-pop' : ''}`}
      style={{ left: Math.round(x), top: Math.round(y) }}
      aria-hidden="true"
      data-testid={testId}
      data-bubble={bubble}
    >
      <span className="speech-body">
        {sign && <Sign name={sign} size={16} />}
        <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
      </span>
      <Tail />
    </span>
  );
}
