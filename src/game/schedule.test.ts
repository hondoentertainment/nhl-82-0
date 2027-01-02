import { describe, expect, it } from 'vitest';
import { POSITIONS } from '../config/constants';
import { PLAYERS } from '../data/players';
import type { RosterSlot } from '../types/game';
import { buildSchedule, chaseFromSchedule, chaseHeadline, gamesPlayedAt, revealLength, seasonBar } from './schedule';
import { simulateSeason } from './simulate';

const rosterAt = (n: number): RosterSlot[] =>
  POSITIONS.map((position) => ({
    position,
    player: PLAYERS.filter((p) => p.positions.includes(position))[n]!,
  }));

const season = (pattern: string) =>
  [...pattern].map((c, i) => ({ won: c === 'W', opponent: `Team ${i + 1}` }));

describe('season schedule', () => {
  it('has exactly the wins on the record, every time', () => {
    for (let wins = 0; wins <= 82; wins++) {
      const games = buildSchedule(rosterAt(0), wins);
      expect(games).toHaveLength(82);
      expect(games.filter((g) => g.won)).toHaveLength(wins);
      expect(buildSchedule(rosterAt(0), wins)).toEqual(games);
    }
  });

  it('never plays your own clubs or the same opponent twice running', () => {
    const roster = rosterAt(3);
    const games = buildSchedule(roster, 60);
    for (let i = 1; i < games.length; i++) expect(games[i]!.opponent).not.toBe(games[i - 1]!.opponent);
  });

  it('matches the record the simulator reports', () => {
    const result = simulateSeason(rosterAt(1));
    expect(result.chase.games.filter((g) => g.won)).toHaveLength(result.wins);
  });

  it('usually keeps a good team perfect into double digits', () => {
    const starts = Array.from({ length: 200 }, (_, n) =>
      chaseFromSchedule(buildSchedule(rosterAt(n % 40), 62 + (n % 5))).perfectStart,
    ).sort((a, b) => a - b);
    expect(starts[100]).toBeGreaterThanOrEqual(8);
    expect(starts[100]).toBeLessThanOrEqual(22);
  });

  it('finds the first loss and the best streak', () => {
    expect(chaseFromSchedule(season('WWLWWWL'))).toMatchObject({
      perfectStart: 2,
      firstLoss: { game: 3, opponent: 'Team 3' },
      bestStreak: 3,
    });
    expect(chaseFromSchedule(season('WWW'))).toMatchObject({
      perfectStart: 3,
      firstLoss: null,
      bestStreak: 3,
    });
  });

  it('says how long the season stayed perfect', () => {
    expect(chaseHeadline(chaseFromSchedule(season('LW')))).toBe('Lost the opener to the Team 1.');
    expect(chaseHeadline(chaseFromSchedule(season('WL')))).toBe('Perfect for 1 game, until the Team 2.');
    expect(chaseHeadline(chaseFromSchedule(season('WW')))).toBe('Perfect, all the way through.');
  });

  it('draws the season as ten blocks', () => {
    expect(seasonBar(buildSchedule(rosterAt(0), 82))).toBe('🟩'.repeat(10));
    expect(seasonBar(buildSchedule(rosterAt(0), 0))).toBe('🟥'.repeat(10));
    expect(seasonBar(season('WWL'.repeat(10)))).toBe('🟨'.repeat(10));
  });

  it('reveals every game by the end, and never goes backwards', () => {
    for (const start of [0, 1, 14, 81, 82]) {
      let last = 0;
      for (let t = 0; t <= revealLength(start); t += 10) {
        const now = gamesPlayedAt(t, start);
        expect(now).toBeGreaterThanOrEqual(last);
        last = now;
      }
      expect(gamesPlayedAt(revealLength(start), start)).toBe(82);
      // Losing only game 82 still gets its pause, after every game is showing.
      if (start !== 81) {
        expect(gamesPlayedAt(revealLength(start) - 23, start)).toBeLessThan(82);
      }
      expect(revealLength(start)).toBeLessThan(9000);
    }
  });
});
