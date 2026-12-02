// group: ERS-ARAYUZ
// Focus after a modal window closes (docs/17 §9): back to the opener only when it was lost, never taken
// from where the person has already moved it (the map search lost its list that way, decision 0046).
// The cases and their answers are written by hand.
import { describe, expect, it } from 'vitest';
import { focusWasLost } from './focus.ts';

const body = { name: 'body' };
const inside = { name: 'close button' };
const search = { name: 'search field' };
const dialog = { contains: (n: unknown) => n === inside };

describe('[ERS-ARAYUZ] focus after a window closes', () => {
  it('is lost when nothing, the page body or something inside the closed window has it', () => {
    expect(focusWasLost(null, body, dialog)).toBe(true);
    expect(focusWasLost(body, body, dialog)).toBe(true);
    expect(focusWasLost(inside, body, dialog)).toBe(true);
  });

  it('is not lost when the person has moved it on: the opener stays where it is', () => {
    expect(focusWasLost(search, body, dialog)).toBe(false);
  });

  it('without a window to look in, only an empty or body focus counts as lost', () => {
    expect(focusWasLost(inside, body, undefined)).toBe(false);
    expect(focusWasLost(null, body, null)).toBe(true);
  });
});
