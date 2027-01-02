import type { GameMode } from '../config/constants';
import type { SeasonResult } from '../types/game';
import { challengeShareUrl } from './challenge';
import { seasonBar } from './schedule';

/** Modes where everyone gets the same spins, so naming your picks gives them away. */
export function isSharedDraft(mode: GameMode | null): boolean {
  return mode === 'daily' || mode === 'challenge';
}

export function buildShareText(input: {
  result: SeasonResult;
  mode: GameMode | null;
  modeLabel: string;
  rosterNames: string[];
  dateKey?: string | null;
  challengeCode?: string | null;
  origin?: string;
}): string {
  const { result, mode, challengeCode } = input;
  const { chase } = result;
  const origin = input.origin ?? window.location.origin;
  return [
    `82-0 ${input.modeLabel}${mode === 'daily' && input.dateKey ? ` ${input.dateKey}` : ''}`,
    `${result.wins}-${result.losses} · ${result.gradeLabel}`,
    seasonBar(chase.games),
    chase.firstLoss ? `Started ${chase.perfectStart}-0 · Best streak ${chase.bestStreak}` : 'A perfect season',
    ...(isSharedDraft(mode) ? [] : [input.rosterNames.join(' · ')]),
    challengeCode ? `Same spins, your turn: ${challengeShareUrl(challengeCode, origin)}` : origin,
  ].join('\n');
}
