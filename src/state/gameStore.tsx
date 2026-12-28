import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import {
  MODE_LABELS,
  POSITIONS,
  STORAGE_KEYS,
  spinDurationMs,
  type Decade,
  type GameMode,
  type Position,
} from '../config/constants';
import { FRANCHISE_BY_ID } from '../data/franchises';
import { allPlayers, ensurePool } from '../data/pool';
import { evaluateAchievements, type AchievementId } from '../game/achievements';
import { recordCareerResult } from '../game/career';
import {
  decodeChallengeSeed,
  encodeChallengeSeed,
  newChallengeSeed,
} from '../game/challenge';
import { trackEvent } from '../game/analytics';
import { submitChallengeBoard } from '../game/challengeBoard';
import { saveDailyRecord, utcDateKey } from '../game/daily';
import { submitDailyBoard } from '../game/dailyBoard';
import { recordDailyHistory } from '../game/dailyHistory';
import { loadDisplayName } from '../game/displayName';
import { spinForRound } from '../game/draftSequence';
import { playerFilterForMode } from '../data/nations';
import { allowsRedraw, canUndoLastPick } from '../game/draftRules';
import {
  clearDraft,
  loadDraft,
  saveDraft,
  type SavedDraft,
  type UndoPoint,
} from '../game/draftSave';
import { tryAddLeaderboardEntry } from '../game/leaderboard';
import { simulateCup } from '../game/playoffs';
import { recordRematch } from '../game/rematch';
import { hashString, mulberry32 } from '../game/rng';
import { maxPickSalary, playerSalary, rosterSpend, SALARY_CAP_M } from '../game/salary';
import { simulateSeason } from '../game/simulate';
import {
  spinDecadeForFranchise,
  spinNewFranchise,
  spinWithEligibility,
  getAvailablePlayers,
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

interface GameState {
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

type Action =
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

const initialState: GameState = {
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
function rosterFromPicks(picks: SubmittedPick[]): RosterSlot[] | null {
  const byId = new Map(allPlayers().map((p) => [p.id, p]));
  const roster = emptyRoster().map((slot) => {
    const pick = picks.find((p) => p.position === slot.position);
    return { ...slot, player: pick ? (byId.get(pick.playerId) ?? null) : null };
  });
  return roster.filter((s) => s.player).length === picks.length ? roster : null;
}

function openPositions(roster: RosterSlot[]): Position[] {
  return roster.filter((s) => !s.player).map((s) => s.position);
}

function takenIds(roster: RosterSlot[]): Set<string> {
  return new Set(roster.filter((s) => s.player).map((s) => s.player!.id));
}

function reducer(state: GameState, action: Action): GameState {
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

interface GameContextValue {
  state: GameState;
  startGame: (mode: GameMode, franchiseId?: string, challengeCode?: string) => void;
  startEraLock: (decade: Decade) => void;
  resumeDraft: (mode: GameMode) => void;
  beginFranchiseSelect: () => void;
  beginDecadeSelect: () => void;
  spin: () => void;
  skipTeam: () => void;
  skipDecade: () => void;
  respinEmpty: () => void;
  pickPlayer: (player: Player, position: Position) => void;
  undoLastPick: () => void;
  finishReveal: () => void;
  submitToBoard: () => Promise<void>;
  goHome: () => void;
  setScreen: (screen: Screen) => void;
  availablePlayers: Player[];
  franchiseName: string;
  salarySpent: number;
  salaryRemaining: number | null;
  /** Most the next pick may cost and still leave enough for the open slots. */
  salaryLimit: number | null;
  modeLabel: string;
  canUndo: boolean;
}

const GameContext = createContext<GameContextValue | null>(null);

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const startGeneration = useRef(0);

  // Keep the draft on this device until its result is recorded. That includes the
  // reveal, or a refresh there would let the last pick be made again.
  useEffect(() => {
    if ((state.screen !== 'draft' && state.screen !== 'reveal') || !state.mode || state.spinning) return;
    if (!state.spin && !state.picks.length) return;
    saveDraft({
      mode: state.mode,
      picks: state.picks,
      spins: state.spins,
      spin: state.spin,
      round: state.round,
      teamSkips: state.teamSkips,
      decadeSkips: state.decadeSkips,
      randSeed: state.randSeed,
      dateKey: state.dateKey,
      lockedFranchiseId: state.lockedFranchiseId,
      lockedDecade: state.lockedDecade,
      challengeCode: state.challengeCode,
      undo: state.lastPick && {
        spin: state.lastPick.spin,
        round: state.lastPick.round,
        teamSkips: state.lastPick.teamSkips,
        decadeSkips: state.lastPick.decadeSkips,
        randSeed: state.lastPick.randSeed,
      },
    });
  }, [state]);

  const resumeDraft = useCallback((mode: GameMode) => {
    const generation = ++startGeneration.current;
    void ensurePool().then(() => {
      if (generation !== startGeneration.current) return;
      const draft = loadDraft(mode);
      const roster = draft && rosterFromPicks(draft.picks);
      if (draft && roster) dispatch({ type: 'RESUME', draft, roster });
      else {
        clearDraft(mode);
        dispatch(mode === 'daily' ? { type: 'START', mode: 'daily' } : { type: 'RESET' });
      }
    });
  }, []);

  const startGame = useCallback(
    (mode: GameMode, franchiseId?: string, challengeCode?: string) => {
      // Daily is one attempt, so starting it again picks up where it stopped.
      if (mode === 'daily' && loadDraft('daily')) {
        resumeDraft('daily');
        return;
      }
      const generation = ++startGeneration.current;
      void ensurePool().then(() => {
        if (generation !== startGeneration.current) return;
        dispatch({ type: 'START', mode, franchiseId, challengeCode });
      });
    },
    [resumeDraft],
  );

  const startEraLock = useCallback((decade: Decade) => {
    const generation = ++startGeneration.current;
    void ensurePool().then(() => {
      if (generation !== startGeneration.current) return;
      dispatch({ type: 'START', mode: 'eralock', decade });
    });
  }, []);

  const beginFranchiseSelect = useCallback(() => {
    const generation = ++startGeneration.current;
    void ensurePool().then(() => {
      if (generation !== startGeneration.current) return;
      dispatch({ type: 'SET_SCREEN', screen: 'franchise-select' });
    });
  }, []);

  const beginDecadeSelect = useCallback(() => {
    const generation = ++startGeneration.current;
    void ensurePool().then(() => {
      if (generation !== startGeneration.current) return;
      dispatch({ type: 'SET_SCREEN', screen: 'decade-select' });
    });
  }, []);

  const spin = useCallback(() => {
    dispatch({ type: 'SPIN_START' });
    const result = spinForRound({
      mode: state.mode,
      round: state.round,
      randSeed: state.randSeed,
      dateKey: state.dateKey,
      openPositions: openPositions(state.roster),
      drafted: takenIds(state.roster),
      lockedFranchiseId: state.lockedFranchiseId,
      lockedDecade: state.lockedDecade,
    });
    const generation = startGeneration.current;
    window.setTimeout(() => {
      // Quit mid-spin: the reels must not land in whatever is played next.
      if (generation !== startGeneration.current) return;
      dispatch({ type: 'SPIN_DONE', spin: result });
    }, spinDurationMs());
  }, [
    state.dateKey,
    state.lockedDecade,
    state.lockedFranchiseId,
    state.mode,
    state.randSeed,
    state.roster,
    state.round,
  ]);

  const skipTeam = useCallback(() => dispatch({ type: 'SKIP_TEAM' }), []);
  const skipDecade = useCallback(() => dispatch({ type: 'SKIP_DECADE' }), []);
  const respinEmpty = useCallback(() => dispatch({ type: 'RESPIN' }), []);

  const pickPlayer = useCallback((player: Player, position: Position) => {
    dispatch({ type: 'PICK', player, position });
  }, []);

  const undoLastPick = useCallback(() => dispatch({ type: 'UNDO_LAST_PICK' }), []);

  const postResult = useCallback(async (): Promise<number | null> => {
    const { mode, dateKey, challengeCode, picks } = state;
    const displayName = loadDisplayName() || undefined;
    const send =
      mode === 'daily' && dateKey
        ? () => submitDailyBoard({ dateKey, picks, displayName })
        : mode === 'challenge' && challengeCode
          ? () => submitChallengeBoard({ code: challengeCode, picks, displayName })
          : null;
    if (!send) return null;

    const generation = startGeneration.current;
    dispatch({ type: 'SET_BOARD', status: 'sending' });
    const { rank, error } = await send();
    const dailyRank = mode === 'daily' ? (rank ?? null) : null;
    if (generation === startGeneration.current) {
      dispatch({ type: 'SET_BOARD', status: error ? 'failed' : 'posted', dailyRank });
    }
    return dailyRank;
  }, [state]);

  const submitToBoard = useCallback(async () => {
    await postResult();
  }, [postResult]);

  const finishReveal = useCallback(() => {
    const { mode, roster, dateKey, challengeCode } = state;
    if (!mode) return;

    const result = simulateSeason(roster, { mode });
    result.cup = simulateCup(roster, {
      regularWins: result.wins,
      seed: state.randSeed,
      mode,
    });
    const rosterNames = roster.map((s) => s.player?.name ?? '—');
    const summary = {
      wins: result.wins,
      losses: result.losses,
      gradeLabel: result.gradeLabel,
      rosterNames,
    };

    const madeLeaderboard =
      mode === 'classic' &&
      tryAddLeaderboardEntry({
        ...summary,
        id: `${Date.now()}-${result.wins}`,
        mode,
        createdAt: new Date().toISOString(),
      });

    if (mode === 'daily' && dateKey) {
      saveDailyRecord({ ...summary, dateKey, completed: true });
      recordDailyHistory({ ...summary, dateKey });
    }

    if (mode === 'challenge' && challengeCode) {
      recordRematch(challengeCode, { ...summary, label: loadDisplayName() || 'You' });
      trackEvent('challenge_finish', { wins: result.wins });
    }

    const career = recordCareerResult({
      mode,
      result,
      dateKey,
      rosterNames,
      challengeCode,
      lockedFranchiseId: state.lockedFranchiseId,
      lockedDecade: state.lockedDecade,
    });
    const newAchievements = evaluateAchievements({
      mode,
      result,
      rosterPlayers: roster.map((s) => s.player),
      career,
    });

    try {
      localStorage.setItem(
        STORAGE_KEYS.lastResult,
        JSON.stringify({ result, rosterNames, mode }),
      );
    } catch {
      /* ignore */
    }

    clearDraft(mode);
    dispatch({ type: 'SET_RESULT', result, madeLeaderboard, newAchievements });
    // The season is already decided, so a slow network must not hold it back.
    void postResult().then((rank) => {
      if (mode === 'daily') trackEvent('daily_finish', { wins: result.wins, rank: rank ?? 0 });
    });
  }, [postResult, state]);

  const goHome = useCallback(() => {
    startGeneration.current += 1;
    dispatch({ type: 'RESET' });
  }, []);
  const setScreen = useCallback(
    (screen: Screen) => dispatch({ type: 'SET_SCREEN', screen }),
    [],
  );

  const salarySpent = useMemo(
    () => rosterSpend(state.roster.map((s) => s.player)),
    [state.roster],
  );
  const salaryRemaining =
    state.salaryCap != null ? state.salaryCap - salarySpent : null;
  const salaryLimit =
    state.salaryCap != null ? maxPickSalary(state.roster, state.salaryCap) : null;

  const availablePlayers = useMemo(() => {
    if (!state.spin) return [];
    return getAvailablePlayers(
      state.spin,
      openPositions(state.roster),
      takenIds(state.roster),
      playerFilterForMode(state.mode),
    );
  }, [state.mode, state.roster, state.spin]);

  const franchiseName = state.spin
    ? FRANCHISE_BY_ID[state.spin.franchiseId]?.name ?? state.spin.franchiseId
    : state.lockedFranchiseId
      ? FRANCHISE_BY_ID[state.lockedFranchiseId]?.name ?? state.lockedFranchiseId
      : '';

  const modeLabel = state.mode ? MODE_LABELS[state.mode] : '';
  const canUndo = !!state.lastPick && canUndoLastPick(state.mode);

  const value = useMemo(
    () => ({
      state,
      startGame,
      startEraLock,
      resumeDraft,
      beginFranchiseSelect,
      beginDecadeSelect,
      spin,
      skipTeam,
      skipDecade,
      respinEmpty,
      pickPlayer,
      undoLastPick,
      finishReveal,
      submitToBoard,
      goHome,
      setScreen,
      availablePlayers,
      franchiseName,
      salarySpent,
      salaryRemaining,
      salaryLimit,
      modeLabel,
      canUndo,
    }),
    [
      state,
      startGame,
      startEraLock,
      resumeDraft,
      beginFranchiseSelect,
      beginDecadeSelect,
      spin,
      skipTeam,
      skipDecade,
      respinEmpty,
      pickPlayer,
      undoLastPick,
      finishReveal,
      submitToBoard,
      goHome,
      setScreen,
      availablePlayers,
      franchiseName,
      salarySpent,
      salaryRemaining,
      salaryLimit,
      modeLabel,
      canUndo,
    ],
  );

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used within GameProvider');
  return ctx;
}
