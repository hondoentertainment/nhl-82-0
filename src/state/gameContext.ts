import { createContext, useContext } from 'react';
import type { Decade, GameMode, Position } from '../config/constants';
import type { Player } from '../types/game';
import type { GameState, Screen } from './gameReducer';

export interface GameContextValue {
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

export const GameContext = createContext<GameContextValue | null>(null);

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used within GameProvider');
  return ctx;
}
