// group: U2U-IZLE
// Where the building's parts sit (decisions 0035, 0038, 0041 and 0042). The heights and ground rows are the
// pictures' own (art-sizes.ts: roof 81; frontend 82/75; api 82/75; service 69/63; ai 68/62; test
// 67/57; docs 68/58; config 61/54; scaffold 68/59; lobby 67/55; data 63/56, as height/ground); every
// sum below is worked out by hand from those.
import { describe, expect, it } from 'vitest';
import { ART_SIZES } from './art-sizes.ts';
import { DESK_AT, fitBuilding, fitScale, HELPER_GAP, layoutScene, SLOTS, slotsOf, WING_W } from './layout.ts';
import type { Floor } from './scene-model.ts';

const floor = (layer: Floor['layer'], finding?: string): Floor =>
  finding ? { layer, files: 0, heat: 0, finding } : { layer, files: 1, heat: 0 };
const rowsOf = (l: ReturnType<typeof layoutScene>) => l.rows.map((r) => [r.key, r.art, r.x, r.y, r.flip]);

describe('U2U-IZLE building layout', () => {
  it('stacks one tower: the roof, the floors, the lobby, the basement; the street under the lobby', () => {
    const l = layoutScene({ floors: [floor('frontend'), floor('test', 'KR-T2:project')], basement: floor('data') }, 1);
    // 81 → frontend (82) → 163 scaffold (68) → 231 lobby (67) → 298 data (63) → 361.
    expect(rowsOf(l)).toEqual([
      ['frontend', 'frontend', 8, 81, false],
      ['test', 'scaffold', 8, 163, false],
      ['lobby', 'lobby', 8, 231, false],
      ['data', 'data', 8, 298, false],
    ]);
    expect(l.roofs).toEqual([{ x: 2, y: 0, flip: false }]);
    // 231 + 55; the street under the lobby, at 231 + 67.
    expect(l.groundOf('lobby')).toBe(286);
    expect(l.street).toBe(298);
    expect(l.groundOf('docs')).toBeUndefined();
    expect([l.liftTop, l.liftBottom, l.liftX, l.carX]).toEqual([81, 361, 380, 393]);
    expect(l.stops).toEqual([163, 231, 298]);
    // The street ends at 298 + 32 = 330, above the basement's foot: 361 + 8.
    expect([l.width, l.height]).toEqual([412, 369]);
    // No mirrored floor: a desk is where the picture has it, and the way in from the lift is left.
    expect([l.at('frontend', 330), l.away('frontend')]).toEqual([338, -1]);
  });

  it('puts two floors on each storey in two wings, the lower-numbered on the right, mirrored', () => {
    const l = layoutScene({ floors: [floor('frontend'), floor('api'), floor('service')], basement: floor('data') }, 2);
    // Storeys from the top: [frontend | api] 82 tall from 81, [service | lobby] 69 tall from 163. A
    // shorter picture stands on the storey's floor: lobby at 163 + 69 − 67.
    expect(rowsOf(l)).toEqual([
      ['frontend', 'frontend', 8, 81, false],
      ['api', 'api', 406, 81, true],
      ['service', 'service', 8, 163, false],
      ['lobby', 'lobby', 406, 165, true],
      ['data', 'data', 406, 232, true],
    ]);
    expect(l.roofs).toEqual([
      { x: 2, y: 0, flip: false },
      { x: 400, y: 0, flip: true },
    ]);
    // People stand on their own picture's floor line: 163 + 63 on service, 165 + 55 in the lobby.
    expect([l.groundOf('service'), l.groundOf('lobby')]).toEqual([226, 220]);
    // The street under the lobby's storey: 165 + 67.
    expect([l.groundOf('frontend'), l.groundOf('api'), l.street]).toEqual([156, 156, 232]);
    expect([l.liftTop, l.liftBottom, l.carX]).toEqual([81, 295, 393]);
    expect(l.stops).toEqual([163, 232]);
    // 8 + 372 + 26 + 372 + 8; the basement ends at 232 + 63 = 295, the street at 232 + 32 = 264.
    expect([l.width, l.height]).toEqual([786, 303]);
    // On the mirrored wing a desk 330 from the picture's left is 330 from its right: 406 + 372 − 330.
    expect([l.at('api', 330), l.away('api')]).toEqual([448, 1]);
    expect([l.at('frontend', 330), l.away('frontend')]).toEqual([338, -1]);
  });

  it('stands an odd floor out alone on top of the right wing, with the left roof a storey lower', () => {
    const l = layoutScene({ floors: [floor('frontend'), floor('api')], basement: undefined }, 2);
    // [frontend] 82 from 81; [api | lobby] 82 from 163, the lobby at 163 + 82 − 67.
    expect(rowsOf(l)).toEqual([
      ['frontend', 'frontend', 406, 81, true],
      ['api', 'api', 8, 163, false],
      ['lobby', 'lobby', 406, 178, true],
    ]);
    expect(l.roofs).toEqual([
      { x: 400, y: 0, flip: true },
      { x: 2, y: 82, flip: false },
    ]);
    // The street under the lobby at 178 + 67 = 245, where the building ends; it ends at 245 + 32 =
    // 277, + 8.
    expect([l.liftTop, l.liftBottom, l.street, l.height]).toEqual([81, 245, 245, 285]);
    expect(l.stops).toEqual([163]);
  });
});

describe('U2U-IZLE residents stand clear', () => {
  it('every floor picture has places for its residents, inside the picture', () => {
    const floors = Object.entries(ART_SIZES)
      .filter(([, s]) => s.ground !== undefined)
      .map(([k]) => k)
      .sort();
    expect(Object.keys(SLOTS).sort()).toEqual(floors);
    for (const { desk, rest } of Object.values(SLOTS)) {
      for (const x of [desk, rest]) expect(x > 20 && x < WING_W - 20).toBe(true);
    }
  });

  it('the one at a desk is clear of the agent and three helpers beside it', () => {
    // The third helper stands at 330 − 3 × 30 = 240, about 14 wide either side; a desk is about 20
    // wide either side of its middle, so a desk's middle at 200 or less ends at 220 at most.
    const third = DESK_AT - 3 * HELPER_GAP;
    expect(third).toBe(240);
    for (const { desk } of Object.values(SLOTS)) expect(desk + 20).toBeLessThan(third - 14);
    // A floor the table does not know falls back to places that keep the same rule.
    expect(slotsOf('nowhere').desk + 20).toBeLessThan(third - 14);
  });
});

describe('U2U-IZLE building fit', () => {
  it('fits both sides, keeps whole device pixels when they lose less than a tenth, and stops at four', () => {
    const l = { width: 786, height: 303 };
    // 1480 / 786 = 1.883, 854 / 303 = 2.82: 1.883; one device pixel would lose half, so 1.88.
    expect(fitScale(1480, 854, l, 1)).toBe(1.88);
    // At two device pixels a CSS pixel: 3.766 → 3 device pixels = 1.5, still more than a tenth less.
    expect(fitScale(1480, 854, l, 2)).toBe(1.88);
    // 1650 / 786 = 2.099 → 2 loses less than a tenth: whole pixels.
    expect(fitScale(1650, 900, l, 1)).toBe(2);
    expect(fitScale(5000, 5000, l, 1)).toBe(4);
    expect(fitScale(0, 854, l, 1)).toBe(1);
  });

  it('draws few floors as one tower and many as two wings, whichever is larger', () => {
    const few = fitBuilding(
      { floors: [floor('frontend'), floor('test', 'KR-T2:project')], basement: floor('data') },
      1480,
      854,
      1,
    );
    // One tower 412 × 369: min(3.59, 2.314) = 2.314; whole pixels (2) would lose more than a tenth
    // (2 < 0.9 × 2.314 = 2.083), so 2.31. Two wings 786 × 302: 1.88.
    expect([few.layout.wings, few.scale]).toEqual([1, 2.31]);

    const seven = ['frontend', 'api', 'service', 'ai', 'test', 'docs', 'config'] as const;
    const many = fitBuilding({ floors: seven.map((x) => floor(x)), basement: floor('data') }, 1480, 854, 1);
    // One tower: 81 + 497 floors + 67 lobby + 63 basement + 8 = 716 tall → 854 / 716 = 1.193 → 1.19.
    // Two wings: storeys 82, 69, 68, 67 from 81 → 367, basement to 430, + 8 = 438 tall: min(1.883, 1.95).
    expect([many.layout.wings, many.layout.height, many.scale]).toEqual([2, 438, 1.88]);

    // A phone's column, 380 wide and 675 tall: the tower (0.92) beats the wings (0.48).
    const phone = fitBuilding({ floors: seven.map((x) => floor(x)), basement: floor('data') }, 380, 675, 3);
    expect([phone.layout.wings, phone.scale]).toEqual([1, 0.92]);
  });
});
