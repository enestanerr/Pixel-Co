// The people who live on the building's floors (decision 0040), so it is never empty, as in the
// chosen style frame. They are a picture, not news: who is at work is the agent and its helpers, and
// whether a floor was worked on lately is said by its link (building.tsx) and the guide.
import { LAYER_IDS } from '@seyir/core';
import { CAST } from './art.ts';
import type { Spot } from './scene-model.ts';

export type ResidentPose = 'type' | 'doze' | 'mug';

export interface Resident {
  /** At the floor's desk, or beside it on a coffee break. */
  slot: 'desk' | 'break';
  pose: ResidentPose;
  person: string;
}

/**
 * A floor's residents. At the desk one types where the floor was worked on lately and dozes where it
 * is quiet; in the lobby nobody sleeps, the one there holds a coffee. One more takes a coffee break,
 * except in the lobby and on the floor the agent is at or going to, which it and its helpers fill.
 * The cast is dealt out two by two in the layers' order (the lobby last), so neighbouring floors have
 * different people, a floor always has the same ones, and never one person twice (the cast is odd).
 */
export function residentsOf(key: Spot, warm: boolean, agentHere: boolean): Resident[] {
  const k = key === 'lobby' ? LAYER_IDS.length : LAYER_IDS.indexOf(key);
  const person = (n: number): string => CAST[n % CAST.length] ?? 'gran';
  const out: Resident[] = [
    { slot: 'desk', pose: key === 'lobby' ? 'mug' : warm ? 'type' : 'doze', person: person(2 * k) },
  ];
  if (!agentHere && key !== 'lobby') out.push({ slot: 'break', pose: 'mug', person: person(2 * k + 1) });
  return out;
}
