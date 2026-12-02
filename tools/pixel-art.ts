// Prepares the Atölye's pixel art from generated sheets (decision 0035). Development only; nothing
// here ships. Usage:
//   node tools/pixel-art.ts analyze <sheet.png>
//   node tools/pixel-art.ts sheet <sheet.png> --names a,b,c --out <dir> --cell 4 [--colours 96] [--width 372] [--cut a,b]
//   node tools/pixel-art.ts sprites <sheet.png> --names a,b --out <dir> --cell 4 [--colours 48] [--speck 10]
//   node tools/pixel-art.ts crop <art.png> --box x,y,w,h --out <file.png>
//   node tools/pixel-art.ts patch <original.png> --edited <edited.png> --out <file.png> [--size 744x164] [--mirror] [--edge 3] [--fit g,g,g/o,o,o --whole]
//   node tools/pixel-art.ts frame <frame.png> --box x,y,w,h --out <file.png> --size WxH [--sky [--seeds x,y;x,y]] [--overlap n] [--mirror]
//   node tools/pixel-art.ts manifest <art dir> --out <file.ts> [--floors a,b] [--floor-scale 2] [--scaled a,b]
// `sheet` cuts a sheet at its magenta bars, `sprites` at the background around each figure. Both
// reduce the colours of the full-size picture first, then put it on a pixel grid (one colour per
// cell, the cell's most common), then remove lone pixels. Names `-` skip a part. `patch` keeps an
// original picture and takes from an edited one only what the edit changed (decision 0042), then
// shrinks the result by area. `manifest` writes the size of every picture and, for the floors, the
// row people stand on; floors stored at `--floor-scale` times the art's resolution are given in art
// pixels.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  bestOffset,
  crop,
  cutOut,
  cutSky,
  decodePng,
  despeckle,
  encodePng,
  findSquareGrid,
  fitWidth,
  groundLine,
  hardAlpha,
  type Img,
  isMagenta,
  mirror,
  patch,
  reduceColours,
  sample,
  seamless,
  shrink,
  splitRows,
  trim,
} from './pixel-art-lib.ts';

const [command, file, ...rest] = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
if (!command || !file) {
  console.error('usage: node tools/pixel-art.ts analyze|sheet|sprites|crop|manifest <path> [options]');
  process.exit(2);
}

/** The part without the magenta columns at its sides (a column a fifth magenta or more). */
function inner(img: Img): Img {
  const magentaColumn = (x: number): boolean => {
    let n = 0;
    for (let y = 0; y < img.height; y++) {
      const p = (y * img.width + x) * 4;
      if (isMagenta(img.data[p] ?? 0, img.data[p + 1] ?? 0, img.data[p + 2] ?? 0)) n++;
    }
    return n > img.height * 0.2;
  };
  let x0 = 0;
  let x1 = img.width;
  while (x0 < x1 && magentaColumn(x0)) x0++;
  while (x1 > x0 && magentaColumn(x1 - 1)) x1--;
  return crop(img, x0, 0, x1 - x0, img.height);
}

/** The picture on its pixel grid: the cell size given by hand (read off an enlarged crop), or found. */
function toGrid(img: Img): { art: Img; cell: string } {
  const forced = option('cell');
  const g = findSquareGrid(img);
  if (forced) {
    const cell = Number(forced);
    g.x = { cell, offset: bestOffset(img, 'x', cell) };
    g.y = { cell, offset: bestOffset(img, 'y', cell) };
  }
  return { art: sample(img, g.x, g.y, { inset: 0, bits: 8 }), cell: `${g.x.cell}` };
}

const names = (option('names') ?? '').split(',');
const out = option('out') ?? '.';

if (command === 'analyze') {
  const sheet = decodePng(readFileSync(file));
  const parts = splitRows(sheet).map((r) => inner(crop(sheet, 0, r.y, sheet.width, r.height)));
  console.log(`sheet ${sheet.width}x${sheet.height}, ${parts.length} parts`);
  for (const [i, part] of parts.entries()) {
    const { art, cell } = toGrid(part);
    console.log(`part ${i}: ${part.width}x${part.height} px, cell ${cell}, art ${art.width}x${art.height}`);
  }
} else if (command === 'sheet') {
  const sheet = decodePng(readFileSync(file));
  const parts = splitRows(sheet).map((r) => inner(crop(sheet, 0, r.y, sheet.width, r.height)));
  const colours = Number(option('colours') ?? 96);
  const width = option('width') ? Number(option('width')) : undefined;
  // Parts whose flat background becomes transparent (the roof on its sky); these keep their width.
  const cuts = new Set((option('cut') ?? '').split(','));
  mkdirSync(out, { recursive: true });
  for (const [i, part] of parts.entries()) {
    const name = names[i];
    if (!name || name === '-') continue;
    // Colours are reduced on the full-size part first: shading noise and the halos the image model
    // leaves along outlines then fall into one palette entry, and the cell vote is stable.
    let { art, cell } = toGrid(reduceColours(part, colours));
    art = despeckle(art);
    if (cuts.has(name)) art = cutOut(art);
    else if (width) art = fitWidth(art, width);
    writeFileSync(join(out, `${name}.png`), encodePng(art));
    console.log(`${name}: cell ${cell}, ${art.width}x${art.height}`);
  }
} else if (command === 'sprites') {
  const sheet = decodePng(readFileSync(file));
  const colours = Number(option('colours') ?? 48);
  mkdirSync(out, { recursive: true });
  // The figures are found on the full-size sheet (a group of columns with something in them, within
  // a band of rows with something in them); each is then put on a grid of its own, since the image
  // model's grid drifts across a sheet.
  const full = reduceColours(sheet, colours);
  const mask = cutOut(full);
  const opaque = (img: Img, x: number, y: number): boolean => (img.data[(y * img.width + x) * 4 + 3] ?? 0) > 0;
  const runs = (length: number, on: (i: number) => boolean): Array<[number, number]> => {
    const found: Array<[number, number]> = [];
    for (let i = 0, start = -1; i <= length; i++) {
      const lit = i < length && on(i);
      if (lit && start < 0) start = i;
      if (!lit && start >= 0) {
        found.push([start, i]);
        start = -1;
      }
    }
    return found;
  };
  const rowLit = (y: number): boolean => {
    for (let x = 0; x < mask.width; x++) if (opaque(mask, x, y)) return true;
    return false;
  };
  const pad = 12;
  // A speck the model left between two figures is narrower than any figure: it is skipped, not
  // given the next figure's name.
  const speck = Number(option('speck') ?? 10);
  let n = 0;
  for (const [y0, y1] of runs(mask.height, rowLit)) {
    if (y1 - y0 < speck) continue;
    const colLit = (x: number): boolean => {
      for (let y = y0; y < y1; y++) if (opaque(mask, x, y)) return true;
      return false;
    };
    for (const [x0, x1] of runs(mask.width, colLit)) {
      if (x1 - x0 < speck) continue;
      const name = names[n++];
      if (!name || name === '-') continue;
      const box = crop(full, Math.max(0, x0 - pad), Math.max(0, y0 - pad), x1 - x0 + 2 * pad, y1 - y0 + 2 * pad);
      // Figures are sampled at half their drawn pixel (`--cell 2.4` for pixels of about 4.8) and
      // drawn at half size: the image model's pixels are 4 to 6 wide, so a grid of whole pixels
      // misses one-pixel eyes, while every drawn pixel covers at least one half-size cell.
      const sprite = trim(cutOut(despeckle(toGrid(box).art)));
      writeFileSync(join(out, `${name}.png`), encodePng(sprite));
      console.log(`${name}: ${sprite.width}x${sprite.height}`);
    }
  }
  console.log(`${n} figures`);
} else if (command === 'crop') {
  const [x, y, w, h] = (option('box') ?? '').split(',').map(Number);
  const img = decodePng(readFileSync(file));
  writeFileSync(out, encodePng(crop(img, x ?? 0, y ?? 0, w ?? img.width, h ?? img.height)));
  console.log(`${basename(out)}: ${w}x${h}`);
} else if (command === 'patch') {
  const original = decodePng(readFileSync(file));
  let edited = decodePng(readFileSync(option('edited') ?? ''));
  if (edited.width !== original.width || edited.height !== original.height)
    edited = shrink(edited, original.width, original.height);
  // `--fit 1.05,1.04,1.06/-8,-7,-10`: a colour line found elsewhere (gains / offsets), for an edit of
  // a different room.
  const fitText = option('fit');
  const triple = (s: string | undefined): [number, number, number] => {
    const [r, g, b] = (s ?? '').split(',').map(Number);
    return [r ?? 1, g ?? 1, b ?? 1];
  };
  const done = patch(original, edited, {
    block: Number(option('block') ?? 8),
    threshold: Number(option('threshold') ?? 40),
    radius: Number(option('radius') ?? 8),
    whole: rest.includes('--whole'),
    ...(fitText ? { fit: { gain: triple(fitText.split('/')[0]), offset: triple(fitText.split('/')[1]) } } : {}),
  });
  // `--edge n`: the top and bottom n rows always the original's. The edited sheet's strips border its
  // magenta bars, which the model's edges blend into the strip's last row; no one stands there.
  const edge = Number(option('edge') ?? 0);
  for (let yy = 0; yy < original.height; yy++) {
    if (yy >= edge && yy < original.height - edge) continue;
    const from = yy * original.width * 4;
    done.img.data.set(original.data.subarray(from, from + original.width * 4), from);
  }
  const [w, h] = (option('size') ?? `${original.width}x${original.height}`).split('x').map(Number);
  let img = shrink(done.img, w ?? original.width, h ?? original.height);
  if (rest.includes('--mirror')) img = mirror(img);
  writeFileSync(out, encodePng(img));
  const fit = done.gain.map(
    (g, c) => `${g.toFixed(2)}x${(done.offset[c] ?? 0) >= 0 ? '+' : ''}${(done.offset[c] ?? 0).toFixed(0)}`,
  );
  console.log(
    `${basename(out)}: ${img.width}x${img.height}, ${(done.changed * 100).toFixed(0)}% from the edit, colours ${fit.join(' ')}`,
  );
} else if (command === 'frame') {
  // A piece of the style frame itself (decision 0042): `--box` in the frame's pixels, `--sky` to make
  // the sky behind it transparent (`--seeds x,y;x,y` in the box's pixels for pockets outlines close
  // in), `--overlap n` to fade the box's last n columns into its first so it repeats without a seam,
  // then shrunk by area to `--size`.
  const [x, y, w, h] = (option('box') ?? '').split(',').map(Number);
  let img = crop(decodePng(readFileSync(file)), x ?? 0, y ?? 0, w ?? 1, h ?? 1);
  const sky = rest.includes('--sky');
  if (sky) {
    const seeds = (option('seeds') ?? '')
      .split(';')
      .filter(Boolean)
      .map((s) => s.split(',').map(Number) as [number, number]);
    img = cutSky(img, { seeds });
  }
  // `--clear x,y,w,h;x,y,w,h`: boxes of the crop made transparent (pieces of a neighbour it takes in).
  for (const box of (option('clear') ?? '').split(';').filter(Boolean)) {
    const [cx = 0, cy = 0, cw = 0, ch = 0] = box.split(',').map(Number);
    for (let yy = cy; yy < Math.min(img.height, cy + ch); yy++)
      for (let xx = cx; xx < Math.min(img.width, cx + cw); xx++) img.data[(yy * img.width + xx) * 4 + 3] = 0;
  }
  const overlap = Number(option('overlap') ?? 0);
  if (overlap > 0) img = seamless(img, overlap);
  const [sw, sh] = (option('size') ?? `${img.width}x${img.height}`).split('x').map(Number);
  img = shrink(img, sw ?? img.width, sh ?? img.height);
  if (sky) img = hardAlpha(img);
  if (rest.includes('--mirror')) img = mirror(img);
  writeFileSync(out, encodePng(img));
  console.log(`${basename(out)}: ${img.width}x${img.height}`);
} else if (command === 'manifest') {
  // Sizes in art pixels; floors (files directly in the folder whose name is a floor) also get the
  // row people stand on. Sprites live in subfolders and are keyed `folder/name`. A floor stored at
  // `--floor-scale` times the art's resolution is drawn at its art size: its size is divided, and
  // people stand on the art row whose foot meets the slab's top, rounded down into the slab.
  const floors = new Set(String(option('floors') ?? '').split(','));
  const floorScale = Number(option('floor-scale') ?? 1);
  // Other pictures stored at the floors' resolution (the roof, the street, the lift).
  const scaled = new Set(String(option('scaled') ?? '').split(','));
  const lines: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory()) {
        walk(join(dir, entry.name), `${prefix}${entry.name}/`);
      } else if (entry.name.endsWith('.png')) {
        const img = decodePng(readFileSync(join(dir, entry.name)));
        const key = `${prefix}${entry.name.slice(0, -4)}`;
        if (floors.has(key)) {
          const k = floorScale;
          const ground = Math.ceil((groundLine(img, k) + 1) / k) - 1;
          lines.push(`  '${key}': { w: ${img.width / k}, h: ${img.height / k}, ground: ${ground} },`);
        } else {
          const k = scaled.has(key) ? floorScale : 1;
          lines.push(`  '${key}': { w: ${img.width / k}, h: ${img.height / k} },`);
        }
      }
    }
  };
  walk(file, '');
  writeFileSync(
    out,
    [
      `// Generated by \`node tools/pixel-art.ts manifest\` (decision 0035); do not edit by hand.`,
      `// Sizes in art pixels; \`ground\` is the row of a floor that people stand on.`,
      `export const ART_SIZES: Readonly<Record<string, { w: number; h: number; ground?: number }>> = {`,
      ...lines,
      `};`,
      ``,
    ].join('\n'),
  );
  console.log(`${lines.length} pictures`);
} else {
  console.error(`unknown command ${command}`);
  process.exit(2);
}
