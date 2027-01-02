import { describe, expect, it } from 'vitest';
import { PLAYERS } from '../data/players';
import { setPool } from '../data/pool';
import type { RosterSlot } from '../types/game';
import { chemistryHints, lineChemistry } from './chemistry';

setPool(PLAYERS);

function emptyRoster(): RosterSlot[] {
  return (['LW', 'C', 'RW', 'LD', 'RD', 'G'] as const).map((position) => ({
    position,
    player: null,
  }));
}

describe('lineChemistry', () => {
  it('rewards a same-sweater forward line and D-pair', () => {
    const habs = PLAYERS.filter((p) => p.franchiseId === 'mtl' && p.decade === '1970s');
    const lw = habs.find((p) => p.positions.includes('LW'))!;
    const c = habs.find((p) => p.positions.includes('C'))!;
    const rw = habs.find((p) => p.positions.includes('RW'))!;
    const ld = habs.find((p) => p.positions.includes('LD'))!;
    const rd = habs.find((p) => p.positions.includes('RD'))!;
    const g = habs.find((p) => p.positions.includes('G'))!;
    const result = lineChemistry([
      { position: 'LW', player: lw },
      { position: 'C', player: c },
      { position: 'RW', player: rw },
      { position: 'LD', player: ld },
      { position: 'RD', player: rd },
      { position: 'G', player: g },
    ]);
    expect(result.bonus).toBeGreaterThan(0);
    expect(result.notes.some((n) => n.includes('First line'))).toBe(true);
    expect(result.notes.some((n) => n.includes('D-pair'))).toBe(true);
  });

  it('returns nothing for an empty roster', () => {
    expect(lineChemistry(emptyRoster()).bonus).toBe(0);
  });
});

describe('chemistryHints', () => {
  const at = (position: string, from: (p: (typeof PLAYERS)[number]) => boolean) =>
    PLAYERS.find((p) => p.positions.includes(position as never) && from(p))!;
  const edm80 = { franchiseId: 'edm', decade: '1980s' as const };
  const here = PLAYERS.filter((p) => p.franchiseId === 'edm' && p.decade === '1980s');
  const centre = at('C', (p) => p.franchiseId === 'edm');
  const rosterWith = (players: Record<string, (typeof PLAYERS)[number]>) =>
    emptyRoster().map((s) => ({ ...s, player: players[s.position] ?? null }));

  it('says nothing before there is anyone to link with', () => {
    expect(chemistryHints(emptyRoster(), edm80, here)).toEqual([]);
  });

  it('names who a forward would share a sweater with', () => {
    expect(chemistryHints(rosterWith({ C: centre }), edm80, here)).toEqual([
      `A forward here shares the Oilers sweater with ${centre.name}.`,
    ]);
  });

  it('says when a pick completes the line or the D-pair', () => {
    const roster = rosterWith({
      C: centre,
      LW: at('LW', (p) => p.franchiseId === 'edm'),
      LD: at('LD', (p) => p.franchiseId !== 'edm' && p.decade === '1980s'),
    });
    expect(chemistryHints(roster, edm80, here)).toEqual([
      'A forward here completes an all-Oilers first line.',
      'A defenceman here completes an all-1980s D-pair.',
    ]);
  });

  it('stays quiet when nobody available fits, or the mode locks the link in', () => {
    const roster = rosterWith({ C: centre });
    expect(chemistryHints(roster, edm80, here.filter((p) => p.goalie))).toEqual([]);
    expect(chemistryHints(roster, edm80, here, { club: true, decade: true })).toEqual([]);
  });
});
