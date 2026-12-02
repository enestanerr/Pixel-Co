// group: U2U-IZLE
// The people who live on the building's floors (decision 0040). The cast (art.ts) is hijab, beard,
// braids, moustache, punk, gran, wheels, dealt two by two in the layers' order: frontend, api,
// service, data, ai, external, test, config, docs, tooling, then the lobby. Worked out by hand.
import { describe, expect, it } from 'vitest';
import { residentsOf } from './residents.ts';

describe('U2U-IZLE floor residents', () => {
  it('a floor worked on lately has someone typing at the desk and someone on a coffee break', () => {
    // api is the second layer: the cast's 3rd and 4th.
    expect(residentsOf('api', true, false)).toEqual([
      { slot: 'desk', pose: 'type', person: 'braids' },
      { slot: 'break', pose: 'mug', person: 'moustache' },
    ]);
  });

  it('on a quiet floor the one at the desk dozes', () => {
    // data is the fourth layer: 2 * 3 = 6, the cast's last; then 7, round to the first.
    expect(residentsOf('data', false, false)).toEqual([
      { slot: 'desk', pose: 'doze', person: 'wheels' },
      { slot: 'break', pose: 'mug', person: 'hijab' },
    ]);
  });

  it('nobody takes a break on the floor the agent is at; its helpers stand there', () => {
    expect(residentsOf('frontend', true, true)).toEqual([{ slot: 'desk', pose: 'type', person: 'hijab' }]);
    expect(residentsOf('frontend', false, true).map((r) => r.slot)).toEqual(['desk']);
  });

  it('nobody sleeps in the lobby, and nobody takes a break there', () => {
    // The lobby comes after the ten layers: 2 * 10 = 20, and 20 = 2 * 7 + 6, the cast's last.
    for (const warm of [true, false]) {
      for (const agentHere of [true, false]) {
        expect(residentsOf('lobby', warm, agentHere)).toEqual([{ slot: 'desk', pose: 'mug', person: 'wheels' }]);
      }
    }
  });

  it('neighbouring floors have different people and a floor never has one person twice', () => {
    // service and ai stand next to each other in two wings: punk and gran, beard and braids.
    expect(residentsOf('service', false, false).map((r) => r.person)).toEqual(['punk', 'gran']);
    expect(residentsOf('ai', false, false).map((r) => r.person)).toEqual(['beard', 'braids']);
    for (const key of ['external', 'test', 'config', 'docs', 'tooling'] as const) {
      const [desk, rest] = residentsOf(key, false, false);
      expect(rest?.person).not.toBe(desk?.person);
    }
  });
});
