import { useState } from 'react';
import { ACHIEVEMENT_BY_ID } from '../game/achievements';
import { trackEvent } from '../game/analytics';
import { shouldCelebrate } from '../game/celebrate';
import { challengeShareUrl } from '../game/challenge';
import { chaseHeadline } from '../game/schedule';
import { formatTapeLine } from '../game/seasonTape';
import { buildShareText, isSharedDraft } from '../game/shareText';
import { useGame } from '../state/gameContext';
import { Confetti } from './Confetti';
import { HindsightPanel } from './HindsightPanel';
import { RematchBoard } from './RematchBoard';
import { RosterBoard } from './RosterBoard';
import { SeasonStrip } from './SeasonStrip';
import { ShareCard } from './ShareCard';

export function ResultCard() {
  const { state, goHome, startGame, startEraLock, modeLabel, setScreen, submitToBoard } = useGame();
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const result = state.result;
  if (!result) return null;

  const names = state.roster.map((s) => s.player?.name ?? '—');
  const share = buildShareText({
    result,
    mode: state.mode,
    modeLabel,
    rosterNames: names,
    dateKey: state.dateKey,
    challengeCode: state.challengeCode,
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(share);
      trackEvent('share_copy', { mode: modeLabel });
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const copyChallengeLink = async () => {
    if (!state.challengeCode) return;
    try {
      await navigator.clipboard.writeText(challengeShareUrl(state.challengeCode));
      trackEvent('challenge_open', { code: state.challengeCode });
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      setLinkCopied(false);
    }
  };

  return (
    <section data-testid="result">
      <div className="panel result-hero" style={{ textAlign: 'center' }}>
        {shouldCelebrate(result.gradeId) && <Confetti />}
        <p className="section-label">Final record</p>
        <div className="win-counter" data-testid="final-record">
          {result.wins}-{result.losses}
        </div>
        <div className="grade-tag" data-testid="final-grade">
          {result.gradeLabel}
        </div>
        <p className="lede" style={{ margin: '0.5rem auto 0', textAlign: 'center' }}>
          Score {result.score}/1000 · {modeLabel}
          {state.mode === 'tough' ? ` · Toughness ${result.toughnessScore}` : ''}
        </p>
        <SeasonStrip chase={result.chase} />
        <p className="reveal-line" data-testid="chase-headline">
          {chaseHeadline(result.chase)}
        </p>
        {result.chase.firstLoss && (
          <p className="chase-streak">Best streak: {result.chase.bestStreak} straight wins</p>
        )}
        {state.madeLeaderboard && (
          <p className="toast">You made the local all-time board (70+ Classic wins).</p>
        )}
        {state.dailyRank != null && (
          <p className="toast" data-testid="daily-rank">
            Global daily rank: #{state.dailyRank}
          </p>
        )}
        {state.boardStatus === 'sending' && (
          <p className="board-status" role="status">
            Posting to the shared board…
          </p>
        )}
        {state.boardStatus === 'failed' && (
          <div className="board-status" role="status" data-testid="board-failed">
            <p>Your result is saved here, but it did not reach the shared board.</p>
            <button type="button" className="btn btn-secondary" onClick={() => void submitToBoard()}>
              Try again
            </button>
          </div>
        )}
        {state.challengeCode && (
          <p className="toast" data-testid="result-challenge-code">
            Challenge code: {state.challengeCode}
          </p>
        )}
      </div>

      {state.newAchievements.length > 0 && (
        <div className="panel unlock-panel" data-testid="new-achievements">
          <p className="section-label">New badges</p>
          <ul className="unlock-list">
            {state.newAchievements.map((id) => (
              <li key={id}>
                <strong>{ACHIEVEMENT_BY_ID[id].title}</strong>
                <span>{ACHIEVEMENT_BY_ID[id].description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="result-grid">
        <div className="panel">
          <p className="section-label">Strengths</p>
          <ul>
            {result.strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <p className="section-label">Weaknesses</p>
          <ul>
            {result.weaknesses.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      </div>

      {state.mode && (
        <HindsightPanel
          spins={state.spins}
          roster={state.roster}
          mode={state.mode}
          wins={result.wins}
        />
      )}

      {result.chemistryNotes && result.chemistryNotes.length > 0 && (
        <div className="panel" data-testid="chemistry-notes" style={{ marginTop: '1.5rem' }}>
          <p className="section-label">Chemistry</p>
          <ul>
            {result.chemistryNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}

      {result.tape.length > 0 && (
        <div className="panel" data-testid="season-tape" style={{ marginTop: '1.5rem' }}>
          <p className="section-label">Season tape</p>
          <p className="lede" style={{ marginTop: 0 }}>
            Headline games from the 82. Daily and Challenge still score the record only.
          </p>
          <ol className="season-tape">
            {result.tape.map((game) => (
              <li key={`${game.game}-${game.kind}`} data-testid="season-tape-game">
                {formatTapeLine(game)}
              </li>
            ))}
          </ol>
        </div>
      )}

      {result.cup && (
        <div className="panel" data-testid="cup-run" style={{ marginTop: '1.5rem' }}>
          <p className="section-label">Stanley Cup</p>
          {!result.cup.qualified && (
            <p data-testid="cup-missed">Missed the playoffs. Daily and Challenge still score the 82-game record.</p>
          )}
          {result.cup.qualified && result.cup.champion && (
            <p className="toast" data-testid="cup-champion">
              Stanley Cup champions.
            </p>
          )}
          {result.cup.qualified && !result.cup.champion && (
            <p data-testid="cup-eliminated">
              Eliminated in the {result.cup.series[result.cup.series.length - 1]?.round ?? 'playoffs'}.
            </p>
          )}
          {result.cup.qualified && (
            <ol className="cup-series" data-testid="cup-series">
              {result.cup.series.map((s) => (
                <li key={s.round}>
                  <strong>{s.round}</strong>
                  <span>
                    {s.wins}-{s.losses} vs {s.opponent}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {(state.mode === 'daily' || state.mode === 'challenge') && (
            <p className="lede" style={{ marginTop: '0.75rem' }}>
              The shared score is the regular-season record only.
            </p>
          )}
        </div>
      )}

      {state.challengeCode && (
        <div style={{ marginTop: '1.5rem' }}>
          <RematchBoard refreshKey={state.boardStatus} code={state.challengeCode} />
        </div>
      )}

      <p className="section-label">Roster</p>
      <RosterBoard roster={state.roster} />

      <div className="panel" style={{ marginTop: '1.5rem' }}>
        <p className="section-label">Share card</p>
        <ShareCard
          wins={result.wins}
          losses={result.losses}
          gradeLabel={result.gradeLabel}
          modeLabel={modeLabel}
          rosterNames={names}
          chase={result.chase}
          sharedDraft={isSharedDraft(state.mode)}
          challengeCode={state.challengeCode}
        />
      </div>

      <div className="panel" style={{ marginTop: '1.5rem' }}>
        <p className="section-label">Share text</p>
        <div className="share-box">{share}</div>
        <div className="btn-row" style={{ marginTop: '1rem' }}>
          <button type="button" className="btn btn-primary" onClick={copy}>
            Copy result
          </button>
          {state.challengeCode && (
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="copy-challenge-link"
              onClick={copyChallengeLink}
            >
              Copy challenge link
            </button>
          )}
          {state.mode && state.mode !== 'daily' && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() =>
                state.mode === 'challenge' && state.challengeCode
                  ? startGame('challenge', undefined, state.challengeCode)
                  : state.mode === 'eralock' && state.lockedDecade
                    ? startEraLock(state.lockedDecade)
                    : startGame(state.mode!, state.lockedFranchiseId ?? undefined)
              }
            >
              Play again
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => setScreen('career')}>
            Career
          </button>
          <button type="button" className="btn btn-ghost" onClick={goHome}>
            Home
          </button>
        </div>
        {copied && <p className="toast">Copied to clipboard.</p>}
        {linkCopied && <p className="toast">Challenge link copied.</p>}
      </div>
    </section>
  );
}
