import {
  POSITIONS,
  STORAGE_KEYS,
  type Decade,
  type GameMode,
} from '../config/constants';
import type { SpinResult } from '../types/game';
import { utcDateKey } from './daily';
import type { SubmittedPick } from './verifyRun';

/**
 * An unfinished draft, so a refresh or an accidental Quit does not lose it.
 * Players are stored by id and looked up again on resume.
 */
export interface SavedDraft {
  mode: GameMode;
  picks: SubmittedPick[];
  spins: SpinResult[];
  spin: SpinResult | null;
  round: number;
  teamSkips: number;
  decadeSkips: number;
  randSeed: number;
  dateKey: string | null;
  lockedFranchiseId: string | null;
  lockedDecade: Decade | null;
  challengeCode: string | null;
}

/** Daily keeps its own slot so another mode cannot overwrite the one attempt. */
export type DraftSlot = 'daily' | 'other';

export function slotFor(mode: GameMode): DraftSlot {
  return mode === 'daily' ? 'daily' : 'other';
}

function readAll(): Partial<Record<DraftSlot, SavedDraft>> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.drafts);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(drafts: Partial<Record<DraftSlot, SavedDraft>>): void {
  try {
    localStorage.setItem(STORAGE_KEYS.drafts, JSON.stringify(drafts));
  } catch {
    /* storage blocked or full */
  }
}

export function loadDraft(slot: DraftSlot, today = utcDateKey()): SavedDraft | null {
  const draft = readAll()[slot];
  if (!draft || !Array.isArray(draft.picks) || !Array.isArray(draft.spins)) return null;
  if (draft.picks.length >= POSITIONS.length) return null;
  if (slot === 'daily' && draft.dateKey !== today) return null;
  return draft;
}

export function saveDraft(draft: SavedDraft): void {
  writeAll({ ...readAll(), [slotFor(draft.mode)]: draft });
}

export function clearDraft(slot: DraftSlot): void {
  const drafts = readAll();
  delete drafts[slot];
  writeAll(drafts);
}
