import type { Position } from '../config/constants';
import { FRANCHISE_BY_ID } from '../data/franchises';
import type { Player, RosterSlot, SpinResult } from '../types/game';

export interface ChemistryResult {
  bonus: number;
  notes: string[];
}

function clubName(player: Player): string {
  return FRANCHISE_BY_ID[player.franchiseId]?.shortName ?? player.franchiseId;
}

function slot(roster: RosterSlot[], position: RosterSlot['position']): Player | null {
  return roster.find((s) => s.position === position)?.player ?? null;
}

/**
 * Same-sweater / same-era bonuses for the forward line and D-pair.
 * Capped so chemistry flavors the 82 without replacing talent.
 */
export function lineChemistry(roster: RosterSlot[]): ChemistryResult {
  const lw = slot(roster, 'LW');
  const c = slot(roster, 'C');
  const rw = slot(roster, 'RW');
  const ld = slot(roster, 'LD');
  const rd = slot(roster, 'RD');

  let bonus = 0;
  const notes: string[] = [];

  const forwards = [lw, c, rw].filter((p): p is Player => !!p);
  if (forwards.length === 3) {
    const clubs = new Set(forwards.map((p) => p.franchiseId));
    const decades = new Set(forwards.map((p) => p.decade));
    if (clubs.size === 1) {
      bonus += 0.035;
      notes.push(`First line: all ${clubName(forwards[0]!)}`);
    } else if (clubs.size === 2) {
      bonus += 0.016;
      notes.push('First line: two share a sweater');
    }
    if (decades.size === 1 && clubs.size > 1) {
      bonus += 0.018;
      notes.push(`First line: all ${forwards[0]!.decade}`);
    } else if (decades.size === 2 && clubs.size > 1) {
      bonus += 0.008;
    }
  }

  if (ld && rd) {
    if (ld.franchiseId === rd.franchiseId) {
      bonus += 0.024;
      notes.push(`D-pair: ${clubName(ld)} tandem`);
    } else if (ld.decade === rd.decade) {
      bonus += 0.012;
      notes.push(`D-pair: ${ld.decade} pairing`);
    }
  }

  return { bonus: Math.min(bonus, 0.06), notes: notes.slice(0, 3) };
}

const FORWARD: Position[] = ['LW', 'C', 'RW'];
const DEFENCE: Position[] = ['LD', 'RD'];

/**
 * What this spin could do for line chemistry, said before the pick is made.
 * Everyone in a spin shares its club and decade, so it gives away nothing about
 * how good any of them are and is safe in Ice IQ.
 */
export function chemistryHints(
  roster: RosterSlot[],
  spin: SpinResult,
  available: Player[],
  locks: { club?: boolean; decade?: boolean } = {},
): string[] {
  // With the club locked every line is all one club, which is the whole bonus.
  if (locks.club) return [];
  const club = FRANCHISE_BY_ID[spin.franchiseId]?.shortName ?? spin.franchiseId;

  const hintFor = (positions: Position[], whole: string): string | null => {
    const slots = roster.filter((s) => positions.includes(s.position));
    const drafted = slots.flatMap((s) => (s.player ? [s.player] : []));
    const open = slots.filter((s) => !s.player).map((s) => s.position);
    if (!drafted.length || !available.some((p) => p.positions.some((pos) => open.includes(pos)))) {
      return null;
    }
    const completes = open.length === 1;
    const clubmates = drafted.filter((p) => p.franchiseId === spin.franchiseId);
    if (clubmates.length) {
      return completes && clubmates.length === drafted.length
        ? `completes an all-${club} ${whole}`
        : `shares the ${club} sweater with ${clubmates.map((p) => p.name).join(' and ')}`;
    }
    if (!locks.decade && drafted.every((p) => p.decade === spin.decade)) {
      return completes
        ? `completes an all-${spin.decade} ${whole}`
        : `keeps your ${whole} in the ${spin.decade}`;
    }
    return null;
  };

  const forward = hintFor(FORWARD, 'first line');
  const defence = hintFor(DEFENCE, 'D-pair');
  return [
    ...(forward ? [`A forward here ${forward}.`] : []),
    ...(defence ? [`A defenceman here ${defence}.`] : []),
  ];
}
