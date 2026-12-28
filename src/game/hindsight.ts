import { POSITIONS, type GameMode, type Position } from '../config/constants';
import { playerFilterForMode } from '../data/nations';
import type { Player, RosterSlot, SpinResult } from '../types/game';
import { playerRating, rosterStrength, winsFromStrength } from './simulate';
import { getAvailablePlayers, personKey } from './spin';

export interface Hindsight {
  wins: number;
  roster: RosterSlot[];
  /** The search, which is broad but not exhaustive, found no six with more wins. */
  matched: boolean;
}

/** Orders refined with second choices, where chemistry can beat raw rating. */
const REFINED_ORDERS = 12;

/** Every top choice, then each one swapped for its runner-up in turn. */
const SINGLE_SWAPS = [0, ...POSITIONS.map((_, i) => 1 << i)];

/**
 * Challenge codes can be replayed, so showing the answer would spoil the rematch
 * board. Salary Cap would need a budget search this does not do.
 */
export function hasHindsight(mode: GameMode | null): boolean {
  return mode !== null && mode !== 'challenge' && mode !== 'salary';
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

/** The strongest six that could have been drafted from the spins that were used. */
export function bestSixFromSpins(
  spins: SpinResult[],
  drafted: RosterSlot[],
  mode: GameMode,
): Hindsight | null {
  if (spins.length !== POSITIONS.length || !hasHindsight(mode)) return null;

  const filter = playerFilterForMode(mode);
  const choices = spins.map((spin) => {
    const pool = getAvailablePlayers(spin, [...POSITIONS], new Set(), filter);
    return Object.fromEntries(
      POSITIONS.map((position) => [
        position,
        pool
          .filter((p) => p.positions.includes(position))
          .map((player) => ({ player, rating: playerRating(player, position, { mode }) }))
          .sort((a, b) => b.rating - a.rating)
          .slice(0, 2)
          .map((c) => c.player),
      ]),
    ) as Record<Position, Player[]>;
  });

  let best = drafted;
  let bestStrength = rosterStrength(drafted, { mode });

  /** `picks` holds one bit per spin: 0 takes the top choice, 1 the second. */
  const tryOrder = (order: Position[], picks: number): number => {
    const byPosition = new Map<Position, Player>();
    const people = new Set<string>();
    for (const [i, position] of order.entries()) {
      const player = choices[i]![position][(picks >> i) & 1];
      if (!player || people.has(personKey(player.id))) return -1;
      people.add(personKey(player.id));
      byPosition.set(position, player);
    }
    const roster = POSITIONS.map((position) => ({
      position,
      player: byPosition.get(position)!,
    }));
    const strength = rosterStrength(roster, { mode });
    if (strength > bestStrength) {
      best = roster;
      bestStrength = strength;
    }
    return strength;
  };

  const orders = permutations(POSITIONS)
    .map((order) => ({
      order,
      strength: Math.max(...SINGLE_SWAPS.map((picks) => tryOrder(order, picks))),
    }))
    .sort((a, b) => b.strength - a.strength)
    .slice(0, REFINED_ORDERS);
  for (const { order } of orders) {
    for (let picks = 1; picks < 1 << POSITIONS.length; picks++) tryOrder(order, picks);
  }

  const wins = winsFromStrength(bestStrength);
  return {
    wins,
    roster: best,
    matched: wins === winsFromStrength(rosterStrength(drafted, { mode })),
  };
}
