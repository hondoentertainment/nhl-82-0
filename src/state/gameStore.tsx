import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import {
  MODE_LABELS,
  STORAGE_KEYS,
  spinDurationMs,
  type Decade,
  type GameMode,
  type Position,
} from '../config/constants';
import { FRANCHISE_BY_ID } from '../data/franchises';
import { playerFilterForMode } from '../data/nations';
import { ensurePool } from '../data/pool';
import { evaluateAchievements } from '../game/achievements';
import { trackEvent } from '../game/analytics';
import { recordCareerResult } from '../game/career';
import { submitChallengeBoard } from '../game/challengeBoard';
import { saveDailyRecord } from '../game/daily';
import { submitDailyBoard } from '../game/dailyBoard';
import { recordDailyHistory } from '../game/dailyHistory';
import { loadDisplayName } from '../game/displayName';
import { canUndoLastPick } from '../game/draftRules';
import { clearDraft, loadDraft, saveDraft } from '../game/draftSave';
import { spinForRound } from '../game/draftSequence';
import { tryAddLeaderboardEntry } from '../game/leaderboard';
import { simulateCup } from '../game/playoffs';
import { recordRematch } from '../game/rematch';
import { maxPickSalary, rosterSpend } from '../game/salary';
import { simulateSeason } from '../game/simulate';
import { getAvailablePlayers } from '../game/spin';
import type { Player } from '../types/game';
import { GameContext } from './gameContext';
import {
  gameReducer,
  initialState,
  openPositions,
  rosterFromPicks,
  takenIds,
  type Screen,
} from './gameReducer';

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(gameReducer, initialState);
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
