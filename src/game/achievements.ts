import { STORAGE_KEYS, type GameMode, type GradeId } from '../config/constants';
import type { Player, SeasonResult } from '../types/game';
import type { CareerStats } from './career';

export type AchievementId =
  | 'first_season'
  | 'playoffs'
  | 'contender'
  | 'dynasty'
  | 'perfection'
  | 'perfect_start_10'
  | 'perfect_start_25'
  | 'win_streak_20'
  | 'first_daily'
  | 'daily_streak_3'
  | 'daily_streak_7'
  | 'salary_debut'
  | 'franchise_debut'
  | 'ice_debut'
  | 'challenge_debut'
  | 'tough_debut'
  | 'eralock_debut'
  | 'ironman_debut'
  | 'fournations_debut'
  | 'hof_five'
  | 'centurion'
  | 'cup_champion';

export interface AchievementDef {
  id: AchievementId;
  title: string;
  description: string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_season',
    title: 'Opening Faceoff',
    description: 'Finish your first simulated season.',
  },
  {
    id: 'playoffs',
    title: 'Wildcard Night',
    description: 'Reach the PLAYOFF TEAM grade (44+ wins).',
  },
  {
    id: 'contender',
    title: 'Cup Run',
    description: 'Reach CUP CONTENDER (58+ wins).',
  },
  {
    id: 'dynasty',
    title: 'Dynasty Maker',
    description: 'Reach DYNASTY (70+ wins).',
  },
  {
    id: 'perfection',
    title: '82-0',
    description: 'Complete a perfect season.',
  },
  {
    id: 'perfect_start_10',
    title: 'Out of the Gate',
    description: 'Win your first 10 games of a season.',
  },
  {
    id: 'perfect_start_25',
    title: 'Still Perfect',
    description: 'Win your first 25 games of a season.',
  },
  {
    id: 'win_streak_20',
    title: 'Unbeatable',
    description: 'Win 20 in a row at any point in a season.',
  },
  {
    id: 'first_daily',
    title: 'Morning Skate',
    description: 'Complete a Daily Challenge.',
  },
  {
    id: 'daily_streak_3',
    title: 'Hot Streak',
    description: 'Hit a 3-day Daily streak.',
  },
  {
    id: 'daily_streak_7',
    title: 'Iron Calendar',
    description: 'Hit a 7-day Daily streak.',
  },
  {
    id: 'salary_debut',
    title: 'Cap Crunch',
    description: 'Finish a Salary Cap season.',
  },
  {
    id: 'franchise_debut',
    title: 'One Sweater',
    description: 'Finish a One Franchise season.',
  },
  {
    id: 'ice_debut',
    title: 'Blind Ice',
    description: 'Finish an Ice IQ season.',
  },
  {
    id: 'challenge_debut',
    title: 'Duel Ready',
    description: 'Finish a shared Challenge.',
  },
  {
    id: 'tough_debut',
    title: 'Goon Squad',
    description: 'Finish a Toughest Team season.',
  },
  {
    id: 'eralock_debut',
    title: 'Time Warp',
    description: 'Finish an Era Lock season.',
  },
  {
    id: 'ironman_debut',
    title: 'No Safety Net',
    description: 'Finish an Ironman season.',
  },
  {
    id: 'fournations_debut',
    title: 'Face-Off Six',
    description: 'Finish a Four Nations season.',
  },
  {
    id: 'hof_five',
    title: 'Hall of Fame Six',
    description: 'Field five or more Hall of Famers.',
  },
  {
    id: 'centurion',
    title: 'Centurion',
    description: 'Play 100 seasons on this device.',
  },
  {
    id: 'cup_champion',
    title: 'Raise the Cup',
    description: 'Win the Stanley Cup after the 82.',
  },
];

export const ACHIEVEMENT_BY_ID = Object.fromEntries(
  ACHIEVEMENTS.map((a) => [a.id, a]),
) as Record<AchievementId, AchievementDef>;

export type UnlockedMap = Partial<Record<AchievementId, string>>;

export function loadAchievements(): UnlockedMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.achievements);
    if (!raw) return {};
    return JSON.parse(raw) as UnlockedMap;
  } catch {
    return {};
  }
}

export function saveAchievements(map: UnlockedMap): void {
  try {
    localStorage.setItem(STORAGE_KEYS.achievements, JSON.stringify(map));
  } catch {
    /* storage blocked or full */
  }
}

const GRADE_RANK: Record<GradeId, number> = {
  rebuilding: 0,
  playoffs: 1,
  contender: 2,
  dynasty: 3,
  perfection: 4,
};

export interface EvaluateAchievementsInput {
  mode: GameMode;
  result: SeasonResult;
  rosterPlayers: (Player | null)[];
  career: CareerStats;
}

export function evaluateAchievements(input: EvaluateAchievementsInput): AchievementId[] {
  const unlocked = loadAchievements();
  const now = new Date().toISOString();
  const newly: AchievementId[] = [];

  const unlock = (id: AchievementId) => {
    if (unlocked[id]) return;
    unlocked[id] = now;
    newly.push(id);
  };

  unlock('first_season');

  if (GRADE_RANK[input.result.gradeId] >= GRADE_RANK.playoffs) unlock('playoffs');
  if (GRADE_RANK[input.result.gradeId] >= GRADE_RANK.contender) unlock('contender');
  if (GRADE_RANK[input.result.gradeId] >= GRADE_RANK.dynasty) unlock('dynasty');
  if (input.result.gradeId === 'perfection') unlock('perfection');

  if (input.result.chase.perfectStart >= 10) unlock('perfect_start_10');
  if (input.result.chase.perfectStart >= 25) unlock('perfect_start_25');
  if (input.result.chase.bestStreak >= 20) unlock('win_streak_20');

  if (input.mode === 'daily') unlock('first_daily');
  if (input.career.dailyStreak >= 3) unlock('daily_streak_3');
  if (input.career.dailyStreak >= 7) unlock('daily_streak_7');

  if (input.mode === 'salary') unlock('salary_debut');
  if (input.mode === 'franchise') unlock('franchise_debut');
  if (input.mode === 'iceiq') unlock('ice_debut');
  if (input.mode === 'challenge') unlock('challenge_debut');
  if (input.mode === 'tough') unlock('tough_debut');
  if (input.mode === 'eralock') unlock('eralock_debut');
  if (input.mode === 'ironman') unlock('ironman_debut');
  if (input.mode === 'fournations') unlock('fournations_debut');

  const hofCount = input.rosterPlayers.filter((p) => p?.hof).length;
  if (hofCount >= 5) unlock('hof_five');

  if (input.career.gamesPlayed >= 100) unlock('centurion');
  if (input.result.cup?.champion) unlock('cup_champion');

  if (newly.length) saveAchievements(unlocked);
  return newly;
}

export function unlockedCount(map = loadAchievements()): number {
  return Object.keys(map).length;
}
