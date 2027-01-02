import { describe, expect, it } from 'vitest';
import { POSITIONS } from '../config/constants';
import { PLAYERS } from '../data/players';
import { buildShareText } from './shareText';
import { simulateSeason } from './simulate';

const roster = POSITIONS.map((position) => ({
  position,
  player: PLAYERS.find((p) => p.positions.includes(position))!,
}));
const rosterNames = roster.map((s) => s.player.name);
const base = { result: simulateSeason(roster), rosterNames, origin: 'https://example.test' };

describe('share text', () => {
  it('names the roster when nobody else gets the same spins', () => {
    const text = buildShareText({ ...base, mode: 'classic', modeLabel: 'Classic' });
    expect(text).toContain(rosterNames[0]);
    expect(text).toMatch(/[🟩🟨🟥]{10}/u);
    expect(text.endsWith('https://example.test')).toBe(true);
  });

  it('keeps picks out of Daily and Challenge, where they would be spoilers', () => {
    const daily = buildShareText({
      ...base,
      mode: 'daily',
      modeLabel: 'Daily',
      dateKey: '2027-01-02',
    });
    const challenge = buildShareText({
      ...base,
      mode: 'challenge',
      modeLabel: 'Challenge',
      challengeCode: 'ABCD23',
    });
    for (const name of rosterNames) {
      expect(daily).not.toContain(name);
      expect(challenge).not.toContain(name);
    }
    expect(daily).toContain('82-0 Daily 2027-01-02');
    expect(challenge).toContain('https://example.test/c/ABCD23');
  });
});
