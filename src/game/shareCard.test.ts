import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawShareCard } from './shareCard';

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
      rosterNames: ['A', 'B', 'C', 'D', 'E', 'F'],
      challengeCode: 'ABCD23',
    });

    expect(arcs.length).toBeGreaterThan(0);
    // The tallest rounded box on the card is 54px, so 27px is the ceiling.
    expect(Math.max(...arcs.map((a) => a[4]!))).toBeLessThanOrEqual(27);
  });
});
