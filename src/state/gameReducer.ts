import { POSITIONS, type Decade, type GameMode, type Position } from '../config/constants';
import { playerFilterForMode } from '../data/nations';
import { allPlayers } from '../data/pool';
import type { AchievementId } from '../game/achievements';
import { decodeChallengeSeed, encodeChallengeSeed, newChallengeSeed } from '../game/challenge';
import { utcDateKey } from '../game/daily';
import { allowsRedraw, canUndoLastPick } from '../game/draftRules';
import type { SavedDraft, UndoPoint } from '../game/draftSave';
import { hashString, mulberry32 } from '../game/rng';
import { maxPickSalary, playerSalary, SALARY_CAP_M } from '../game/salary';
import {
  getAvailablePlayers,
  spinDecadeForFranchise,
  spinNewFranchise,
  spinWithEligibility,
} from '../game/spin';
import type { SubmittedPick } from '../game/verifyRun';
import type { Player, RosterSlot, SeasonResult, SpinResult } from '../types/game';

export type Screen =
  | 'home'
  | 'franchise-select'
  | 'draft'
  | 'reveal'
  | 'result'
  | 'how'
  | 'leaderboard'
  | 'career'
  | 'decade-select'
  | 'encyclopedia';

/** Where a Daily or Challenge result is on its way to the shared board. */
export type BoardStatus = 'none' | 'sending' | 'posted' | 'failed';

export interface GameState {
  screen: Screen;
  mode: GameMode | null;
  roster: RosterSlot[];
  round: number;
  spin: SpinResult | null;
  spinning: boolean;
  teamSkips: number;
  decadeSkips: number;
  result: SeasonResult | null;
  showStats: boolean;
  randSeed: number;
  dateKey: string | null;
  madeLeaderboard: boolean;
  dailyRank: number | null;
  salaryCap: number | null;
  lockedFranchiseId: string | null;
  lockedDecade: Decade | null;
  challengeCode: string | null;
  newAchievements: AchievementId[];
  lastPick: LastPickSnapshot | null;
  picks: SubmittedPick[];
  /** The spin each pick was made from. */
  spins: SpinResult[];
  boardStatus: BoardStatus;
}

interface LastPickSnapshot extends UndoPoint {
  roster: RosterSlot[];
  picks: SubmittedPick[];
  spins: SpinResult[];
}

export type GameAction =
  | { type: 'SET_SCREEN'; screen: Screen }
  | {
      type: 'START';
      mode: GameMode;
      franchiseId?: string;
      challengeCode?: string;
      decade?: Decade;
    }
  | { type: 'RESUME'; draft: SavedDraft; roster: RosterSlot[] }
  | { type: 'SPIN_START' }
  | { type: 'SPIN_DONE'; spin: SpinResult }
  | { type: 'SKIP_TEAM' }
  | { type: 'SKIP_DECADE' }
  | { type: 'RESPIN' }
  | { type: 'PICK'; player: Player; position: Position }
  | { type: 'UNDO_LAST_PICK' }
  | {
      type: 'SET_RESULT';
      result: SeasonResult;
      madeLeaderboard: boolean;
      newAchievements: AchievementId[];
    }
  | { type: 'SET_BOARD'; status: BoardStatus; dailyRank?: number | null }
  | { type: 'RESET' };

function emptyRoster(): RosterSlot[] {
  return POSITIONS.map((position) => ({ position, player: null }));
}

function createRng(seed: number): () => number {
  return mulberry32(seed);
}

export const initialState: GameState = {
  screen: 'home',
  mode: null,
  roster: emptyRoster(),
  round: 1,
  spin: null,
  spinning: false,
  teamSkips: 1,
  decadeSkips: 1,
  result: null,
  showStats: true,
  randSeed: Date.now(),
  dateKey: null,
  madeLeaderboard: false,
  dailyRank: null,
  salaryCap: null,
  lockedFranchiseId: null,
  lockedDecade: null,
  challengeCode: null,
  newAchievements: [],
  lastPick: null,
  picks: [],
  spins: [],
  boardStatus: 'none',
};

function snapshotLastPick(state: GameState): LastPickSnapshot | null {
  if (!canUndoLastPick(state.mode) || !state.spin) return null;
  return {
    roster: state.roster,
    spin: state.spin,
    round: state.round,
    teamSkips: state.teamSkips,
    decadeSkips: state.decadeSkips,
    randSeed: state.randSeed,
    picks: state.picks,
    spins: state.spins,
  };
}

function showsStats(mode: GameMode): boolean {
  return mode !== 'iceiq' && mode !== 'daily';
}

/** Null when this build no longer knows one of the drafted players. */
export function rosterFromPicks(picks: SubmittedPick[]): RosterSlot[] | null {
  const byId = new Map(allPlayers().map((p) => [p.id, p]));
  const roster = emptyRoster().map((slot) => {
    const pick = picks.find((p) => p.position === slot.position);
    return { ...slot, player: pick ? (byId.get(pick.playerId) ?? null) : null };
  });
  return roster.filter((s) => s.player).length === picks.length ? roster : null;
}

export function openPositions(roster: RosterSlot[]): Position[] {
  return roster.filter((s) => !s.player).map((s) => s.position);
}

export function takenIds(roster: RosterSlot[]): Set<string> {
  return new Set(roster.filter((s) => s.player).map((s) => s.player!.id));
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'SET_SCREEN':
      return { ...state, screen: action.screen };
    case 'START': {
      const isDaily = action.mode === 'daily';
      const isSalary = action.mode === 'salary';
      const isFranchise = action.mode === 'franchise';
      const isChallenge = action.mode === 'challenge';
      const isEraLock = action.mode === 'eralock';
      const isIronman = action.mode === 'ironman';
      const dateKey = isDaily ? utcDateKey() : null;
      let seed: number;
      let challengeCode: string | null = null;
      if (isDaily) {
        seed = hashString(`nhl820-daily-${dateKey}`);
      } else if (isChallenge) {
        const fromCode = action.challengeCode
          ? decodeChallengeSeed(action.challengeCode)
          : null;
        seed = fromCode ?? newChallengeSeed();
        challengeCode = encodeChallengeSeed(seed);
      } else {
        seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
      }
      return {
        ...initialState,
        screen: 'draft',
        mode: action.mode,
        showStats: showsStats(action.mode),
        teamSkips: isIronman || isDaily || isFranchise || isChallenge ? 0 : isEraLock ? 2 : 1,
        decadeSkips:
          isIronman || isDaily || isChallenge || isEraLock ? 0 : isFranchise ? 2 : 1,
        randSeed: seed,
        dateKey,
        roster: emptyRoster(),
        salaryCap: isSalary ? SALARY_CAP_M : null,
        lockedFranchiseId: isFranchise ? (action.franchiseId ?? null) : null,
        lockedDecade: isEraLock ? (action.decade ?? null) : null,
        challengeCode,
        lastPick: null,
        picks: [],
      };
    }
    case 'RESUME': {
      const { undo, ...draft } = action.draft;
      const picks = draft.picks.slice(0, -1);
      const lastPosition = draft.picks.at(-1)?.position;
      return {
        ...initialState,
        ...draft,
        lastPick: undo && {
          ...undo,
          picks,
          spins: draft.spins.slice(0, -1),
          roster: action.roster.map((slot) =>
            slot.position === lastPosition ? { ...slot, player: null } : slot,
          ),
        },
        screen: draft.picks.length === POSITIONS.length ? 'reveal' : 'draft',
        roster: action.roster,
        showStats: showsStats(draft.mode),
        salaryCap: draft.mode === 'salary' ? SALARY_CAP_M : null,
      };
    }
    case 'SPIN_START':
      return { ...state, spinning: true };
    case 'SPIN_DONE':
      return { ...state, spinning: false, spin: action.spin };
    case 'SKIP_TEAM': {
      if (!state.spin || state.teamSkips <= 0 || state.lockedFranchiseId) return state;
      const rand = createRng(state.randSeed + state.round * 97 + 11);
      const spin = spinNewFranchise(
        rand,
        state.spin.decade,
        state.spin.franchiseId,
        playerFilterForMode(state.mode),
      );
      return {
        ...state,
        teamSkips: state.teamSkips - 1,
        spin,
        randSeed: state.randSeed + 13,
      };
    }
    case 'SKIP_DECADE': {
      if (state.decadeSkips <= 0) return state;
      const rand = createRng(state.randSeed + state.round * 91 + 17);
      const filter = playerFilterForMode(state.mode);
      const spin = state.lockedFranchiseId
        ? spinDecadeForFranchise(rand, state.lockedFranchiseId, state.spin?.decade, filter)
        : spinWithEligibility(
            rand,
            openPositions(state.roster),
            takenIds(state.roster),
            40,
            state.lockedFranchiseId,
            state.lockedDecade,
            filter,
          );
      return {
        ...state,
        decadeSkips: state.decadeSkips - 1,
        spin,
        randSeed: state.randSeed + 29,
      };
    }
    case 'RESPIN': {
      if (!state.spin || !allowsRedraw(state.mode)) return state;
      const open = openPositions(state.roster);
      const taken = takenIds(state.roster);
      const filter = playerFilterForMode(state.mode);
      let nextSeed = state.randSeed + 41;
      let spin = state.spin;
      for (let i = 0; i < 24; i++) {
        const rand = createRng(nextSeed + state.round * 53 + 7 + i * 17);
        spin = spinWithEligibility(
          rand,
          open,
          taken,
          40,
          state.lockedFranchiseId,
          state.lockedDecade,
          filter,
        );
        const pool = getAvailablePlayers(spin, open, taken, filter);
        if (!pool.length) {
          nextSeed += 3;
          continue;
        }
        if (state.salaryCap == null) break;
        const limit = maxPickSalary(state.roster, state.salaryCap);
        if (pool.some((p) => playerSalary(p) <= limit)) break;
        nextSeed += 3;
      }
      return { ...state, spin, randSeed: nextSeed };
    }
    case 'PICK': {
      if (state.salaryCap != null) {
        const limit = maxPickSalary(state.roster, state.salaryCap);
        if (playerSalary(action.player) > limit) return state;
      }
      const lastPick = snapshotLastPick(state);
      const roster = state.roster.map((slot) =>
        slot.position === action.position
          ? { ...slot, player: action.player }
          : slot,
      );
      const filled = roster.every((s) => s.player);
      return {
        ...state,
        roster,
        spin: null,
        round: filled ? state.round : state.round + 1,
        screen: filled ? 'reveal' : 'draft',
        lastPick,
        picks: [...state.picks, { position: action.position, playerId: action.player.id }],
        spins: state.spin ? [...state.spins, state.spin] : state.spins,
      };
    }
    case 'UNDO_LAST_PICK': {
      if (!state.lastPick || !canUndoLastPick(state.mode)) return state;
      return {
        ...state,
        roster: state.lastPick.roster,
        spin: state.lastPick.spin,
        round: state.lastPick.round,
        teamSkips: state.lastPick.teamSkips,
        decadeSkips: state.lastPick.decadeSkips,
        randSeed: state.lastPick.randSeed,
        lastPick: null,
        picks: state.lastPick.picks,
        spins: state.lastPick.spins,
        screen: 'draft',
        spinning: false,
      };
    }
    case 'SET_RESULT':
      if (state.result) return state;
      return {
        ...state,
        result: action.result,
        madeLeaderboard: action.madeLeaderboard,
        newAchievements: action.newAchievements,
        screen: 'result',
      };
    case 'SET_BOARD':
      return {
        ...state,
        boardStatus: action.status,
        dailyRank: action.dailyRank ?? state.dailyRank,
      };
    case 'RESET':
      return { ...initialState, screen: 'home' };
    default:
      return state;
  }
}
