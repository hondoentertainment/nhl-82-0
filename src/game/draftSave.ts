import {
  POSITIONS,
  STORAGE_KEYS,
  type Decade,
  type GameMode,
} from '../config/constants';
import type { SpinResult } from '../types/game';
import { utcDateKey } from './daily';
import type { SubmittedPick } from './verifyRun';

export interface UndoPoint {
  spin: SpinResult;
  round: number;
  teamSkips: number;
  decadeSkips: number;
  randSeed: number;
}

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
  /** What Undo returns to; its roster is the picks without the last one. */
  undo: UndoPoint | null;
}

/** One unfinished draft per mode, so starting another mode never replaces it. */
type SavedDrafts = Partial<Record<GameMode, SavedDraft>>;

function readAll(): SavedDrafts {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.drafts);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(drafts: SavedDrafts): void {
  try {
    localStorage.setItem(STORAGE_KEYS.drafts, JSON.stringify(drafts));
  } catch {
    /* storage blocked or full */
  }
}

export function loadDraft(mode: GameMode, today = utcDateKey()): SavedDraft | null {
  const draft = readAll()[mode];
  if (!draft || !Array.isArray(draft.picks) || !Array.isArray(draft.spins)) return null;
  if (draft.picks.length > POSITIONS.length) return null;
  if (mode === 'daily' && draft.dateKey !== today) return null;
  return draft;
}

/** Every unfinished draft except Daily, which resumes from its own card. */
export function loadOpenDrafts(): SavedDraft[] {
  return (Object.keys(readAll()) as GameMode[])
    .filter((mode) => mode !== 'daily')
    .map((mode) => loadDraft(mode))
    .filter((draft) => draft !== null);
}

export function saveDraft(draft: SavedDraft): void {
  writeAll({ ...readAll(), [draft.mode]: draft });
}

export function clearDraft(mode: GameMode): void {
  const drafts = readAll();
  delete drafts[mode];
  writeAll(drafts);
}
