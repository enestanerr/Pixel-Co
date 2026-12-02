// `@seyir/core/band`: the band's layout and words, the part of core the mod embeds (decision 0029).
// The brand comes along so the mod reads its command name and default port without core's index.
export { brand } from '../brand.ts';
export {
  BAND_DROP_ORDER,
  BAND_GAP,
  BAND_MARKS,
  BAR_CELLS,
  type BandInput,
  type BandKey,
  type BandOptions,
  type BandPart,
  type BandPartKind,
  bandText,
  bandWidth,
  barCells,
  cellWidth,
  type FallbackReason,
  layoutBand,
  workshopHref,
} from './layout.ts';
