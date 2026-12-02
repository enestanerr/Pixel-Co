// The tray's marks and the app's icon, drawn here as PNG files (decision 0033): no picture is kept in
// the repository and no drawing library is added. The tray's mark changes shape with the state, not
// only its colour: a filled dot while it runs, a ring while a session waits for the person, a cross
// once it has stopped; the tooltip and the menu's first line say the state in words.
import { crc32, deflateSync } from 'node:zlib';

export type Mark = 'running' | 'waiting' | 'stopped';

type Rgba = readonly [number, number, number, number];

const COLOURS: Readonly<Record<Mark, Rgba>> = {
  running: [34, 139, 84, 255],
  waiting: [196, 128, 18, 255],
  stopped: [196, 48, 48, 255],
};

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A PNG of `size` × `size` RGBA pixels, each given by `pixel(x, y)`. */
export function png(size: number, pixel: (x: number, y: number) => Rgba): Buffer {
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    rows[row] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const at = row + 1 + x * 4;
      rows[at] = r;
      rows[at + 1] = g;
      rows[at + 2] = b;
      rows[at + 3] = a;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const CLEAR: Rgba = [0, 0, 0, 0];

/** The tray's mark of `size` pixels for a state. */
export function trayMark(mark: Mark, size: number): Buffer {
  const colour = COLOURS[mark];
  const c = (size - 1) / 2;
  const outer = size * 0.42;
  const ring = size * 0.14;
  return png(size, (x, y) => {
    const d = Math.hypot(x - c, y - c);
    if (d > outer) return CLEAR;
    if (mark === 'waiting') return d >= outer - ring ? colour : CLEAR;
    if (mark === 'stopped') {
      const onCross = Math.abs(x - y) <= size * 0.08 || Math.abs(x + y - 2 * c) <= size * 0.08;
      return d >= outer - ring || onCross ? colour : CLEAR;
    }
    return colour;
  });
}

/** The app's icon: a light ring on a deep blue square with rounded corners, 256 pixels. */
export function appIcon(size = 256): Buffer {
  const navy: Rgba = [24, 45, 82, 255];
  const light: Rgba = [236, 241, 247, 255];
  const radius = size * 0.18;
  const c = (size - 1) / 2;
  return png(size, (x, y) => {
    const dx = Math.max(radius - x, 0, x - (size - 1 - radius));
    const dy = Math.max(radius - y, 0, y - (size - 1 - radius));
    if (Math.hypot(dx, dy) > radius) return CLEAR;
    const d = Math.hypot(x - c, y - c);
    return d <= size * 0.3 && d >= size * 0.2 ? light : navy;
  });
}
