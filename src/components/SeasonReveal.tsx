import { useEffect, useMemo, useState } from 'react';
import { SEASON_GAMES } from '../config/constants';
import { chaseHeadline, gamesPlayedAt, revealLength } from '../game/schedule';
import { simulateSeason } from '../game/simulate';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useGame } from '../state/gameContext';
import { SeasonStrip } from './SeasonStrip';

/** How long the full season stays up before the result screen takes over. */
const HOLD_MS = 900;
const E2E_SPEED = 60;

export function SeasonReveal() {
  const { state, finishReveal } = useGame();
  const reducedMotion = useReducedMotion();
  const { chase } = useMemo(
    () => simulateSeason(state.roster, { mode: state.mode }),
    [state.mode, state.roster],
  );
  const { perfectStart } = chase;
  const [animated, setPlayed] = useState(0);
  const played = reducedMotion ? SEASON_GAMES : animated;

  useEffect(() => {
    const speed = window.__E2E__ ? E2E_SPEED : 1;
    const length = reducedMotion ? 0 : revealLength(perfectStart);
    const start = performance.now();
    let frame = 0;
    let timeout = 0;

    const tick = (now: number) => {
      const elapsed = (now - start) * speed;
      setPlayed(gamesPlayedAt(elapsed, perfectStart));
      if (elapsed < length) frame = requestAnimationFrame(tick);
      else timeout = window.setTimeout(finishReveal, HOLD_MS / speed);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [finishReveal, perfectStart, reducedMotion]);

  const wins = chase.games.slice(0, played).filter((g) => g.won).length;
  const lostYet = played > perfectStart;
  const done = played >= SEASON_GAMES;

  return (
    <section className="reveal-stage panel" data-testid="reveal">
      <p className="section-label">
        {done ? 'Final' : `Game ${Math.min(played + 1, SEASON_GAMES)} of ${SEASON_GAMES}`}
      </p>
      <div className="win-counter" data-perfect={!lostYet}>
        {wins}
        <span className="win-counter-losses">-{played - wins}</span>
      </div>
      <SeasonStrip chase={chase} played={played} />
      <p className="reveal-line" role="status">
        {lostYet || done ? chaseHeadline(chase) : 'Still perfect.'}
      </p>
      {!done && (
        <button type="button" className="btn btn-ghost" data-testid="skip-reveal" onClick={finishReveal}>
          Skip to the result
        </button>
      )}
    </section>
  );
}
