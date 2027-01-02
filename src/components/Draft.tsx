import { useEffect, useMemo, useRef } from 'react';
import { ROUNDS } from '../config/constants';
import { chemistryHints } from '../game/chemistry';
import {
  allowsRedraw,
  canRespinEmptyPool,
  canUndoLastPick,
  emptyPoolCopy,
  emptyPoolKind,
} from '../game/draftRules';
import { formatSalary, playerSalary } from '../game/salary';
import { useGame } from '../state/gameContext';
import { PlayerPicker } from './PlayerPicker';
import { RosterBoard } from './RosterBoard';
import { SpinReels } from './SpinReels';

export function Draft() {
  const {
    state,
    spin,
    skipTeam,
    skipDecade,
    respinEmpty,
    pickPlayer,
    undoLastPick,
    availablePlayers,
    franchiseName,
    goHome,
    modeLabel,
    salarySpent,
    salaryRemaining,
    salaryLimit,
    canUndo,
  } = useGame();

  const spinLabel = state.lockedFranchiseId
    ? 'Spin decade'
    : state.lockedDecade
      ? 'Spin franchise'
      : 'Spin franchise + decade';

  const affordableCount = useMemo(() => {
    if (state.mode !== 'salary' || salaryLimit == null) return availablePlayers.length;
    return availablePlayers.filter((p) => playerSalary(p) <= salaryLimit).length;
  }, [availablePlayers, salaryLimit, state.mode]);

  const chemistry = useMemo(
    () =>
      state.spin
        ? chemistryHints(state.roster, state.spin, availablePlayers, {
            club: !!state.lockedFranchiseId,
            decade: !!state.lockedDecade,
          })
        : [],
    [availablePlayers, state.lockedDecade, state.lockedFranchiseId, state.roster, state.spin],
  );

  const poolKind = emptyPoolKind({
    mode: state.mode,
    hasSpin: !!state.spin,
    spinning: state.spinning,
    availableCount: availablePlayers.length,
    affordableCount,
  });
  const needsRedraw = canRespinEmptyPool(state.mode, poolKind);
  const showUndo = canUndoLastPick(state.mode);
  const fairEmpty = !allowsRedraw(state.mode) && poolKind !== 'none';

  const autoRespinKey = state.spin
    ? `${state.round}|${state.spin.franchiseId}|${state.spin.decade}|${poolKind}`
    : null;
  const lastAutoKey = useRef<string | null>(null);

  useEffect(() => {
    if (!needsRedraw || !autoRespinKey) return;
    if (lastAutoKey.current === autoRespinKey) return;
    lastAutoKey.current = autoRespinKey;
    const delay = typeof window !== 'undefined' && window.__E2E__ ? 40 : 700;
    const id = window.setTimeout(() => respinEmpty(), delay);
    return () => window.clearTimeout(id);
  }, [autoRespinKey, needsRedraw, respinEmpty]);

  return (
    <section data-testid="draft">
      <div className="draft-header">
        <div>
          <h2 data-testid="mode-label">{modeLabel}</h2>
          <div className="round-meta" data-testid="round-meta">
            Round {Math.min(state.round, ROUNDS)} of {ROUNDS}
            {state.lockedFranchiseId && <> · {franchiseName}</>}
            {state.lockedDecade && (
              <>
                {' '}
                · <span data-testid="locked-decade">{state.lockedDecade}</span>
              </>
            )}
            {state.challengeCode && (
              <>
                {' '}
                · Code <span data-testid="challenge-code">{state.challengeCode}</span>
              </>
            )}
            {state.salaryCap != null && salaryRemaining != null && (
              <>
                {' '}
                · Cap {formatSalary(salarySpent)} / {formatSalary(state.salaryCap)} (
                {formatSalary(salaryRemaining)} left)
              </>
            )}
          </div>
        </div>
        <div className="draft-actions">
          {showUndo && (
            <button
              type="button"
              className="btn btn-ghost"
              data-testid="undo-pick"
              disabled={!canUndo}
              onClick={undoLastPick}
            >
              Undo last pick
            </button>
          )}
          <button type="button" className="btn btn-ghost" data-testid="quit" onClick={goHome}>
            Quit
          </button>
        </div>
      </div>

      <div className="panel">
        <p className="section-label">Spin the ice</p>
        <SpinReels spin={state.spin} spinning={state.spinning} />

        {!state.spin && !state.spinning && (
          <button
            type="button"
            className="btn btn-primary"
            data-testid="spin-button"
            onClick={spin}
          >
            {spinLabel}
          </button>
        )}

        {state.spin && !state.spinning && (
          <>
            <p
              className="lede"
              style={{ maxWidth: 'none', marginBottom: '0.75rem' }}
              data-testid="spin-result"
            >
              {state.spin.decade} · {franchiseName}
            </p>
            {(state.teamSkips > 0 || state.decadeSkips > 0) && (
              <div className="skip-row">
                {state.teamSkips > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    data-testid="skip-team"
                    disabled={state.teamSkips <= 0}
                    onClick={skipTeam}
                  >
                    Skip team ({state.teamSkips})
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary"
                  data-testid="skip-decade"
                  disabled={state.decadeSkips <= 0}
                  onClick={skipDecade}
                >
                  Skip decade ({state.decadeSkips})
                </button>
              </div>
            )}
            {chemistry.length > 0 && (
              <div className="chemistry-hint" data-testid="chemistry-hint">
                <strong>Chemistry</strong>
                {chemistry.map((hint) => (
                  <p key={hint}>{hint}</p>
                ))}
              </div>
            )}
            <p className="section-label">Select your player</p>
            {(needsRedraw || fairEmpty) && (
              <div className="empty-pool empty-pool-banner" data-testid="empty-pool">
                <p data-testid="empty-pool-copy">{emptyPoolCopy(poolKind, !allowsRedraw(state.mode))}</p>
                {needsRedraw && (
                  <>
                    <p className="empty-pool-hint">Redrawing a new spin — this is not a skip.</p>
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        data-testid="respin"
                        onClick={respinEmpty}
                      >
                        Redraw now
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            <PlayerPicker
              players={availablePlayers}
              roster={state.roster}
              showStats={state.showStats}
              salaryMode={state.mode === 'salary'}
              toughMode={state.mode === 'tough'}
              salaryLimit={salaryLimit}
              blind={state.mode === 'iceiq'}
              onPick={pickPlayer}
            />
          </>
        )}
      </div>

      <p className="section-label" style={{ marginTop: '1.5rem' }}>
        Your roster
      </p>
      <RosterBoard roster={state.roster} />
    </section>
  );
}
