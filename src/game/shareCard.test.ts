import { afterEach, describe, expect, it, vi } from 'vitest';
import { chaseFromSchedule } from './schedule';
import { drawShareCard } from './shareCard';

const chase = chaseFromSchedule(
  Array.from({ length: 82 }, (_, i) => ({ won: i % 4 !== 3, opponent: 'Bruins' })),
);

afterEach(() => vi.restoreAllMocks());

describe('drawShareCard', () => {
  it('never rounds a corner by more than half its box', () => {
    const arcs: number[][] = [];
    const ctx = new Proxy(
      {
        arcTo: (...args: number[]) => arcs.push(args),
        measureText: () => ({ width: 100 }),
        createLinearGradient: () => ({ addColorStop: () => {} }),
      } as Record<string, unknown>,
      { get: (t, key: string) => t[key] ?? (() => {}), set: () => true },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);

    drawShareCard({
      wins: 61,
      losses: 21,
      gradeLabel: 'CUP CONTENDER',
      modeLabel: 'Challenge',
      chase,
      rosterNames: ['A', 'B', 'C', 'D', 'E', 'F'],
      challengeCode: 'ABCD23',
    });

    expect(arcs.length).toBeGreaterThan(0);
    // The tallest rounded box on the card is 54px, so 27px is the ceiling.
    expect(Math.max(...arcs.map((a) => a[4]!))).toBeLessThanOrEqual(27);
  });

  it('draws no names when everyone gets the same spins', () => {
    const drawn: string[] = [];
    const ctx = new Proxy(
      {
        fillText: (text: string) => drawn.push(text),
        measureText: () => ({ width: 100 }),
        createLinearGradient: () => ({ addColorStop: () => {} }),
      } as Record<string, unknown>,
      { get: (t, key: string) => t[key] ?? (() => {}), set: () => true },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    const card = {
      wins: 61,
      losses: 21,
      gradeLabel: 'CUP CONTENDER',
      modeLabel: 'Daily',
      rosterNames: ['Secret Pick'],
      chase,
    };
    drawShareCard({ ...card, sharedDraft: true });
    expect(drawn).not.toContain('Secret Pick');
    expect(drawn).toContain('Perfect for 3 games, until the Bruins.');
    drawShareCard(card);
    expect(drawn).toContain('Secret Pick');
  });
});
