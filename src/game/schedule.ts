import { SEASON_GAMES } from '../config/constants';
import { FRANCHISES } from '../data/franchises';
import type { RosterSlot, SeasonChase, SeasonGame } from '../types/game';
import { hashString, mulberry32 } from './rng';

/** From here on the league has caught up, and a loss is equally likely any night. */
const CAUGHT_UP = SEASON_GAMES / 2;

/** Blocks in the one-line season bar used in share text. */
const BAR_BLOCKS = 10;

function opponentPool(roster: RosterSlot[]): string[] {
  const own = new Set(roster.map((s) => s.player?.franchiseId));
  const away = FRANCHISES.filter((f) => !own.has(f.id));
  return (away.length > 1 ? away : FRANCHISES).map((f) => f.shortName);
}

/**
 * Puts the season's wins and losses in order. The record is already decided by the
 * roster; this only says which nights were lost, and the same six always get the
 * same answer, so the server and every friend see the same season.
 */
export function buildSchedule(roster: RosterSlot[], wins: number): SeasonGame[] {
  const ids = roster.map((s) => s.player?.id ?? '-').join('|');
  const rand = mulberry32(hashString(`nhl820-schedule-${ids}-${wins}`));

  // Early losses are rarer, which is what makes a perfect start worth watching.
  const lost = new Set(
    Array.from({ length: SEASON_GAMES }, (_, i) => ({
      i,
      key: rand() ** (1 / Math.min(i + 1, CAUGHT_UP)),
    }))
      .sort((a, b) => b.key - a.key)
      .slice(0, SEASON_GAMES - wins)
      .map((g) => g.i),
  );

  const pool = opponentPool(roster);
  let last = -1;
  return Array.from({ length: SEASON_GAMES }, (_, i) => {
    let next = Math.floor(rand() * pool.length);
    if (next === last) next = (next + 1) % pool.length;
    last = next;
    return { won: !lost.has(i), opponent: pool[next]! };
  });
}

export function chaseFromSchedule(games: SeasonGame[]): SeasonChase {
  const first = games.findIndex((g) => !g.won);
  let bestStreak = 0;
  let streak = 0;
  for (const game of games) {
    streak = game.won ? streak + 1 : 0;
    bestStreak = Math.max(bestStreak, streak);
  }
  return {
    games,
    perfectStart: first === -1 ? games.length : first,
    firstLoss: first === -1 ? null : { game: first + 1, opponent: games[first]!.opponent },
    bestStreak,
  };
}

/** One sentence on how long the season stayed perfect. */
export function chaseHeadline(chase: SeasonChase): string {
  const { perfectStart, firstLoss } = chase;
  if (!firstLoss) return 'Perfect, all the way through.';
  if (perfectStart === 0) return `Lost the opener to the ${firstLoss.opponent}.`;
  return `Perfect for ${perfectStart} ${perfectStart === 1 ? 'game' : 'games'}, until the ${firstLoss.opponent}.`;
}

/** Ten blocks of the season: green unbeaten, yellow mostly won, red .500 or worse. */
export function seasonBar(games: SeasonGame[]): string {
  return Array.from({ length: BAR_BLOCKS }, (_, i) => {
    const block = games.slice(
      Math.round((i * games.length) / BAR_BLOCKS),
      Math.round(((i + 1) * games.length) / BAR_BLOCKS),
    );
    const won = block.filter((g) => g.won).length;
    if (won === block.length) return '🟩';
    return won * 2 > block.length ? '🟨' : '🟥';
  }).join('');
}

const PERFECT_GAME_MS = 90;
const FIRST_LOSS_PAUSE_MS = 1100;
const LATER_GAME_MS = 22;

/** How many games to show at a point in the reveal: slow while perfect, a beat on the first loss. */
export function gamesPlayedAt(elapsedMs: number, perfectStart: number): number {
  const perfect = Math.floor(elapsedMs / PERFECT_GAME_MS);
  if (perfect <= perfectStart) return Math.min(perfect, SEASON_GAMES);
  const sinceLoss = elapsedMs - (perfectStart + 1) * PERFECT_GAME_MS - FIRST_LOSS_PAUSE_MS;
  const later = Math.max(0, Math.floor(sinceLoss / LATER_GAME_MS));
  return Math.min(perfectStart + 1 + later, SEASON_GAMES);
}

/** Milliseconds until `gamesPlayedAt` reaches the last game. */
export function revealLength(perfectStart: number): number {
  const perfect = Math.min(perfectStart + 1, SEASON_GAMES) * PERFECT_GAME_MS;
  const later = SEASON_GAMES - perfectStart - 1;
  return later < 0 ? perfect : perfect + FIRST_LOSS_PAUSE_MS + later * LATER_GAME_MS;
}
