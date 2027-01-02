import { POSITIONS, SEASON_GAMES, type GameMode, type Position } from '../config/constants';
import type { Player, RosterSlot, SeasonResult } from '../types/game';
import { lineChemistry } from './chemistry';
import { gradeForWins, scoreFromWins } from './grades';
import { buildSchedule, chaseFromSchedule } from './schedule';
import { buildSeasonTape } from './seasonTape';

export interface SimOptions {
  mode?: GameMode | null;
}

/**
 * Toughest Team and Salary Cap rosters land on a lower, narrower strength range
 * than an open draft. `par` is what a well-drafted roster reaches in that mode
 * and `spread` is how fast it pulls away, so 82-0 means the same thing in all of
 * them. balance.test.ts holds every mode to that.
 */
const PAR_STRENGTH = 0.7;
const MODE_PAR: Partial<Record<GameMode, { par: number; spread: number }>> = {
  tough: { par: 0.607, spread: 1.3 },
  salary: { par: 0.434, spread: 2.1 },
};

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Production ranges per 82 games, from replacement level to all-time great.
 * Defencemen get their own range: judged against forwards, even Bobby Orr and
 * Brian Leetch looked average, which put 82-0 out of reach for any roster.
 */
const FORWARD_RANGE = { points: [25, 115], goals: [8, 50], pim: [10, 180] } as const;
const DEFENCE_RANGE = { points: [5, 75], goals: [1, 20], pim: [10, 140] } as const;

function rangeFor(position: Position) {
  return position === 'LD' || position === 'RD' ? DEFENCE_RANGE : FORWARD_RANGE;
}

function within(value: number, [low, high]: readonly [number, number]): number {
  return clamp((value - low) / (high - low), 0, 1);
}

function skaterScore(player: Player, position: Position): number {
  const s = player.skater;
  if (!s) return 0.2;
  const range = rangeFor(position);
  const ptsPart = within(s.g82 + s.a82, range.points);
  const goalPart = within(s.g82, range.goals);
  const tierPart = (player.tier - 1) / 4;
  const hofBonus = player.hof ? 0.06 : 0;
  return clamp(ptsPart * 0.48 + goalPart * 0.16 + tierPart * 0.3 + hofBonus, 0, 1);
}

function goalieScore(player: Player): number {
  const g = player.goalie;
  if (!g) return 0.2;
  const gaaPart = clamp((3.6 - g.gaa) / (3.6 - 1.95), 0, 1);
  const svPart = clamp((g.svPct - 0.875) / (0.93 - 0.875), 0, 1);
  const tierPart = (player.tier - 1) / 4;
  const hofBonus = player.hof ? 0.06 : 0;
  return clamp(gaaPart * 0.36 + svPart * 0.28 + tierPart * 0.24 + hofBonus, 0, 1);
}

function toughnessScore(player: Player, position: Position): number {
  const tierPart = (player.tier - 1) / 4;
  const pim = player.skater?.pim82 ?? 40;
  const pimPart = within(pim, rangeFor(position).pim);
  return clamp(pimPart * 0.7 + tierPart * 0.24 + (player.hof ? 0.06 : 0), 0, 1);
}

export function playerRating(
  player: Player,
  position: Position,
  opts?: SimOptions,
): number {
  const fit = player.positions.includes(position) ? 1 : 0.75;
  // Goalies have no penalty minutes to speak of, so Toughest Team still judges
  // them on goaltending.
  const base =
    position === 'G'
      ? goalieScore(player)
      : opts?.mode === 'tough'
        ? toughnessScore(player, position)
        : skaterScore(player, position);
  return clamp(base * fit, 0, 1);
}

export function rosterToughness(roster: RosterSlot[]): number {
  return roster.reduce((sum, slot) => {
    if (!slot.player) return sum;
    const pim = slot.player.skater?.pim82 ?? (slot.player.goalie ? 20 : 40);
    const fighter = slot.player.tier >= 4 && pim >= 140 ? 80 : 0;
    return sum + Math.round(pim * 1.8) + fighter + (slot.player.hof ? 40 : 0);
  }, 0);
}

function strengthFromRatings(
  ratings: { position: Position; player: Player | null; rating: number }[],
): { strength: number; mean: number; min: number; max: number; balance: number } {
  const filled = ratings.filter((r) => r.player).length;
  const mean =
    filled === 0 ? 0 : ratings.reduce((sum, r) => sum + r.rating, 0) / POSITIONS.length;
  const filledRatings = ratings.filter((r) => r.player).map((r) => r.rating);
  const min = filledRatings.length ? Math.min(...filledRatings) : 0;
  const max = filledRatings.length ? Math.max(...filledRatings) : 0;
  const balance = filledRatings.length ? 1 - (max - min) * 0.35 : 0;
  const legendCount = ratings.filter(
    (r) => r.player && (r.player.tier >= 5 || r.player.hof),
  ).length;
  const legendBonus = legendCount * 0.016;
  let strength = clamp(mean * 0.8 + min * 0.08 + balance * 0.04 + legendBonus, 0, 1);
  if (filled === POSITIONS.length && mean >= 0.78 && min >= 0.68 && legendCount >= 5) {
    strength = clamp(strength + 0.05, 0, 1);
  }
  return { strength, mean, min, max, balance };
}

function finalStrength(base: number, chemistry: number, opts?: SimOptions): number {
  const raw = clamp(base + chemistry, 0, 1);
  const par = opts?.mode ? MODE_PAR[opts.mode] : undefined;
  return par ? clamp(PAR_STRENGTH + (raw - par.par) * par.spread, 0, 1) : raw;
}

/** The strength the season and the playoffs are both played with. */
export function rosterStrength(roster: RosterSlot[], opts?: SimOptions): number {
  const ratings = roster.map((slot) => ({
    position: slot.position,
    player: slot.player,
    rating: slot.player ? playerRating(slot.player, slot.position, opts) : 0,
  }));
  return finalStrength(
    strengthFromRatings(ratings).strength,
    lineChemistry(roster).bonus,
    opts,
  );
}

export function winsFromStrength(strength: number, filled: number = POSITIONS.length): number {
  if (filled < POSITIONS.length) {
    const penalty = (POSITIONS.length - filled) * 12;
    const raw = 22 + strength * 40;
    return clamp(Math.round(raw - penalty), 0, 58);
  }

  const t = clamp(strength, 0, 1);
  let wins: number;
  if (t < 0.45) {
    wins = 22 + (t / 0.45) * 20;
  } else if (t < 0.65) {
    wins = 42 + ((t - 0.45) / 0.2) * 16;
  } else if (t < 0.8) {
    wins = 58 + ((t - 0.65) / 0.15) * 12;
  } else if (t < 0.88) {
    wins = 70 + ((t - 0.8) / 0.08) * 6;
  } else if (t < 0.92) {
    wins = 76 + ((t - 0.88) / 0.04) * 4;
  } else {
    // A perfect season needs about 0.94. balance.test.ts keeps
    // that rare but reachable in every mode.
    wins = 80 + ((t - 0.92) / 0.03) * 2;
  }

  return clamp(Math.round(wins), 0, SEASON_GAMES);
}

export function simulateSeason(
  roster: RosterSlot[],
  opts?: SimOptions,
): SeasonResult {
  const ratings: { position: Position; player: Player | null; rating: number }[] =
    roster.map((slot) => ({
      position: slot.position,
      player: slot.player,
      rating: slot.player ? playerRating(slot.player, slot.position, opts) : 0,
    }));

  const filled = ratings.filter((r) => r.player).length;
  const { strength: baseStrength, mean, min, max, balance } = strengthFromRatings(ratings);
  const chem = lineChemistry(roster);
  const strength = finalStrength(baseStrength, chem.bonus, opts);
  const wins = winsFromStrength(strength, filled);
  const losses = SEASON_GAMES - wins;
  const grade = gradeForWins(wins);
  const games = buildSchedule(roster, wins);
  const toughness = rosterToughness(roster);

  const sorted = [...ratings].filter((r) => r.player).sort((a, b) => b.rating - a.rating);
  const best = sorted[0] ?? null;
  const worst = [...ratings].sort((a, b) => a.rating - b.rating)[0] ?? null;

  const strengths: string[] = [...chem.notes];
  const weaknesses: string[] = [];

  if (best?.player) {
    strengths.push(`Best pick: ${best.player.name} at ${best.position}`);
  }
  if (mean >= 0.78) strengths.push('Elite six-man production');
  if (balance >= 0.9) strengths.push('Balanced across the ice');
  if (ratings.some((r) => r.position === 'G' && r.rating >= 0.85)) {
    strengths.push('Elite goaltending');
  }
  if (opts?.mode === 'tough' && toughness >= 1100) {
    strengths.push('Heavyweight intimidation');
  }

  if (filled < POSITIONS.length) {
    weaknesses.push(`Incomplete roster (${filled}/${POSITIONS.length})`);
  }
  if (worst && worst.rating < 0.45) {
    weaknesses.push(
      worst.player
        ? `Weak link: ${worst.position} (${worst.player.name})`
        : `Empty ${worst.position}`,
    );
  }
  if (max - min > 0.35 && filled === POSITIONS.length) {
    weaknesses.push('Lopsided talent distribution');
  }
  if (!strengths.length) strengths.push('A few bright spots to build on');
  if (!weaknesses.length) weaknesses.push('No glaring holes — chase perfection');

  return {
    wins,
    losses,
    score: scoreFromWins(wins),
    gradeId: grade.id,
    gradeLabel: grade.label,
    strengths: strengths.slice(0, 3),
    weaknesses: weaknesses.slice(0, 3),
    bestPickId: best?.player?.id ?? null,
    weakestSlot: worst?.position ?? null,
    toughnessScore: toughness,
    tape: buildSeasonTape(roster, games),
    chase: chaseFromSchedule(games),
    chemistryBonus: chem.bonus,
    chemistryNotes: chem.notes,
  };
}
