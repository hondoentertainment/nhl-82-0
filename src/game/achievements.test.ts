import { beforeEach, describe, expect, it } from 'vitest';
import { evaluateAchievements } from './achievements';
import { loadCareer } from './career';

describe('achievements', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('unlocks opening faceoff and playoff grades', () => {
    const newly = evaluateAchievements({
      mode: 'classic',
      result: {
        wins: 60,
        losses: 22,
        score: 732,
        gradeId: 'contender',
        gradeLabel: 'CUP CONTENDER',
        strengths: [],
        weaknesses: [],
        bestPickId: null,
        weakestSlot: null,
        toughnessScore: 700,
        tape: [],
        chase: { games: [], perfectStart: 12, firstLoss: { game: 13, opponent: 'Bruins' }, bestStreak: 14 },
      },
      rosterPlayers: [],
      career: loadCareer(),
    });
    expect(newly).toContain('first_season');
    expect(newly).toContain('playoffs');
    expect(newly).toContain('contender');
    expect(newly).toContain('perfect_start_10');
    expect(newly).not.toContain('perfect_start_25');
    expect(newly).not.toContain('win_streak_20');
  });
});
