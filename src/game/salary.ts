import type { Player } from '../types/game';

/** Soft cap in millions — NHL-style budget across 6 slots */
export const SALARY_CAP_M = 88;

const TIER_SALARY: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 8,
  2: 11,
  3: 14,
  4: 18,
  5: 22,
};

export function playerSalary(player: Player): number {
  return TIER_SALARY[player.tier] + (player.hof ? 4 : 0);
}

export function rosterSpend(players: (Player | null | undefined)[]): number {
  return players.reduce((sum, p) => sum + (p ? playerSalary(p) : 0), 0);
}

/** A tier-2 contract. Every position has dozens of them, so it is always fillable. */
const RESERVE_PER_OPEN_SLOT_M = TIER_SALARY[2];

/**
 * The most one pick may cost while still leaving enough to fill the other open
 * slots. Without the reserve, two early stars could strand a draft for good.
 */
export function maxPickSalary(roster: { player: Player | null }[], cap: number): number {
  const remaining = cap - rosterSpend(roster.map((s) => s.player));
  const otherOpenSlots = roster.filter((s) => !s.player).length - 1;
  return remaining - Math.max(0, otherOpenSlots) * RESERVE_PER_OPEN_SLOT_M;
}

export function formatSalary(millions: number): string {
  return `$${millions}M`;
}
