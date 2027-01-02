import { chaseHeadline } from '../game/schedule';
import type { SeasonChase } from '../types/game';

/** The 82, one cell a game. `played` leaves the rest blank while the season runs. */
export function SeasonStrip({ chase, played }: { chase: SeasonChase; played?: number }) {
  const upTo = played ?? chase.games.length;
  return (
    <div
      className="season-strip"
      data-testid="season-strip"
      role="img"
      aria-label={
        played === undefined
          ? `Season game by game. ${chaseHeadline(chase)} Best streak ${chase.bestStreak}.`
          : 'Season in progress'
      }
    >
      {chase.games.map((game, i) => (
        <span
          key={i}
          data-state={
            i >= upTo ? 'ahead' : i < chase.perfectStart ? 'perfect' : game.won ? 'won' : 'lost'
          }
        />
      ))}
    </div>
  );
}
