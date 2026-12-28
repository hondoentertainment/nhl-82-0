import { beforeAll, describe, expect, it } from 'vitest';
import { POSITIONS, SEASON_GAMES, type GameMode, type Position } from '../config/constants';
import { playerFilterForMode } from '../data/nations';
import { PLAYERS } from '../data/players';
import { setPool } from '../data/pool';
import type { Player, RosterSlot, SpinResult } from '../types/game';
import { spinForRound } from './draftSequence';
import { bestSixFromSpins } from './hindsight';
import { maxPickSalary, playerSalary, SALARY_CAP_M } from './salary';
import { playerRating, simulateSeason } from './simulate';
import { getAvailablePlayers, personKey, spinWithEligibility } from './spin';
import { mulberry32 } from './rng';

beforeAll(() => setPool(PLAYERS));

const OPEN_MODES: GameMode[] = ['classic', 'tough', 'fournations', 'ironman'];

function bestAt(position: Position, mode: GameMode): Player {
  return PLAYERS.filter((p) => p.positions.includes(position)).reduce((a, b) =>
    playerRating(b, position, { mode }) > playerRating(a, position, { mode }) ? b : a,
  );
}

type Choice = { player: Player; position: Position };

function draft(
  mode: GameMode,
  seed: number,
  choose: (options: Choice[]) => Choice,
): { roster: RosterSlot[]; spins: SpinResult[] } {
  const roster: RosterSlot[] = POSITIONS.map((position) => ({ position, player: null }));
  const spins: SpinResult[] = [];
  const filter = playerFilterForMode(mode);
  for (let round = 1; round <= POSITIONS.length; round++) {
    const open = roster.filter((s) => !s.player).map((s) => s.position);
    const drafted = new Set(roster.flatMap((s) => (s.player ? [s.player.id] : [])));
    const limit = mode === 'salary' ? maxPickSalary(roster, SALARY_CAP_M) : Infinity;
    let spin = spinForRound({ mode, round, randSeed: seed, openPositions: open, drafted });
    const redraw = mulberry32(seed + round);
    let pool: Player[] = [];
    for (let tries = 0; tries < 200 && !pool.length; tries++) {
      if (tries) spin = spinWithEligibility(redraw, open, drafted, 40, null, null, filter);
      pool = getAvailablePlayers(spin, open, drafted, filter).filter(
        (p) => playerSalary(p) <= limit,
      );
    }
    expect(pool.length, `${mode} seed ${seed} round ${round} is a dead end`).toBeGreaterThan(0);
    const pick = choose(
      pool.flatMap((player) =>
        player.positions
          .filter((p) => open.includes(p))
          .map((position) => ({ player, position })),
      ),
    );
    roster.find((s) => s.position === pick.position)!.player = pick.player;
    spins.push(spin);
  }
  return { roster, spins };
}

function topRated(mode: GameMode) {
  return (options: Choice[]) =>
    options.reduce((a, b) =>
      playerRating(b.player, b.position, { mode }) > playerRating(a.player, a.position, { mode })
        ? b
        : a,
    );
}

function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

describe('season balance', () => {
  it.each(['classic', 'tough'] as GameMode[])('makes 82-0 possible in %s', (mode) => {
    const roster = POSITIONS.map((position) => ({ position, player: bestAt(position, mode) }));
    expect(simulateSeason(roster, { mode }).wins).toBe(SEASON_GAMES);
  });

  it.each([...OPEN_MODES, 'salary'] as GameMode[])(
    'rewards good picks in %s without handing out dynasties',
    (mode) => {
      const good = [];
      const random = [];
      for (let seed = 1; seed <= 150; seed++) {
        const rand = mulberry32(seed);
        good.push(simulateSeason(draft(mode, seed, topRated(mode)).roster, { mode }).wins);
        random.push(
          simulateSeason(
            draft(mode, seed, (o) => o[Math.floor(rand() * o.length)]!).roster,
            { mode },
          ).wins,
        );
      }
      expect(median(good)).toBeGreaterThanOrEqual(52);
      expect(median(good)).toBeLessThan(70);
      expect(median(good)).toBeGreaterThan(median(random));
    },
  );

  it('judges defencemen against defencemen', () => {
    const orr = PLAYERS.find((p) => p.name === 'Bobby Orr' && p.franchiseId === 'bos')!;
    expect(playerRating(orr, orr.positions[0]!)).toBeGreaterThan(0.85);
  });
});

describe('one person, one roster spot', () => {
  it('does not offer another era of a drafted player', () => {
    const [first, second] = PLAYERS.filter((p) => p.name === 'Paul Coffey');
    const pool = getAvailablePlayers(
      { franchiseId: second!.franchiseId, decade: second!.decade },
      [...POSITIONS],
      new Set([first!.id]),
    );
    expect(pool.some((p) => p.name === 'Paul Coffey')).toBe(false);
  });

  it('strips the club and decade from every id', () => {
    for (const p of PLAYERS) {
      expect(p.id).toBe(`${personKey(p.id)}-${p.franchiseId}-${p.decade}`);
    }
  });
});

describe('bestSixFromSpins', () => {
  it('never does worse than the draft, and only uses the spins', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const { roster, spins } = draft('classic', seed, (o) => o[0]!);
      const best = bestSixFromSpins(spins, roster, 'classic')!;
      expect(best.wins).toBeGreaterThanOrEqual(simulateSeason(roster, { mode: 'classic' }).wins);
      expect(simulateSeason(best.roster, { mode: 'classic' }).wins).toBe(best.wins);
      const allowed = spins.map((s) => `${s.franchiseId}|${s.decade}`).sort();
      const used = best.roster.map((s) => `${s.player!.franchiseId}|${s.player!.decade}`).sort();
      expect(used).toEqual(allowed);
    }
  });

  it('stays quiet where it would spoil or mislead', () => {
    const { roster, spins } = draft('classic', 1, (o) => o[0]!);
    expect(bestSixFromSpins(spins, roster, 'challenge')).toBeNull();
    expect(bestSixFromSpins(spins, roster, 'salary')).toBeNull();
  });
});
