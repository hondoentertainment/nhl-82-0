import { useMemo } from 'react';
import type { GameMode } from '../config/constants';
import { FRANCHISE_BY_ID } from '../data/franchises';
import { bestSixFromSpins } from '../game/hindsight';
import type { RosterSlot, SpinResult } from '../types/game';

export function HindsightPanel({
  spins,
  roster,
  mode,
  wins,
}: {
  spins: SpinResult[];
  roster: RosterSlot[];
  mode: GameMode;
  wins: number;
}) {
  const best = useMemo(() => bestSixFromSpins(spins, roster, mode), [spins, roster, mode]);
  if (!best) return null;

  const drafted = new Set(roster.map((s) => s.player?.id));
  const missed = best.wins - wins;

  return (
    <div className="panel result-panel" data-testid="hindsight">
      <p className="section-label">What your spins could have won</p>
      {best.matched ? (
        <p className="toast" data-testid="hindsight-matched">
          We could not find a six in your spins that wins more games. Great draft.
        </p>
      ) : (
        <>
          <p className="hindsight-summary" data-testid="hindsight-summary">
            The best six we found from the same six spins goes{' '}
            <strong>
              {best.wins}-{82 - best.wins}
            </strong>
            , {missed} more win{missed === 1 ? '' : 's'} than yours.
          </p>
          <ul className="hindsight-list">
            {best.roster.map(({ position, player }) =>
              player ? (
                <li key={position}>
                  <span className="slot-pos">{position}</span>
                  <span>
                    <strong>{player.name}</strong>{' '}
                    <span className="hindsight-club">
                      {FRANCHISE_BY_ID[player.franchiseId]?.shortName} {player.decade}
                    </span>
                  </span>
                  {drafted.has(player.id) && <span className="badge hof">Your pick</span>}
                </li>
              ) : null,
            )}
          </ul>
        </>
      )}
    </div>
  );
}
