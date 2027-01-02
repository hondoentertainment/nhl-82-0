import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { useEffect, useRef } from 'react';
import { Career } from './components/Career';
import { DecadeSelect } from './components/DecadeSelect';
import { Draft } from './components/Draft';
import { Encyclopedia } from './components/Encyclopedia';
import { FranchiseSelect } from './components/FranchiseSelect';
import { Home } from './components/Home';
import { HowToPlay } from './components/HowToPlay';
import { Leaderboard } from './components/Leaderboard';
import { ResultCard } from './components/ResultCard';
import { SeasonReveal } from './components/SeasonReveal';
import { useGame } from './state/gameContext';
import { GameProvider } from './state/gameStore';

function ScreenRouter() {
  const { state } = useGame();
  const firstRender = useRef(true);

  // Screens swap in place, so start each one, and each round, from the top.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [state.screen, state.round]);

  switch (state.screen) {
    case 'franchise-select':
      return <FranchiseSelect />;
    case 'decade-select':
      return <DecadeSelect />;
    case 'draft':
      return <Draft />;
    case 'reveal':
      return <SeasonReveal />;
    case 'result':
      return <ResultCard />;
    case 'how':
      return <HowToPlay />;
    case 'leaderboard':
      return <Leaderboard />;
    case 'career':
      return <Career />;
    case 'encyclopedia':
      return <Encyclopedia />;
    default:
      return <Home />;
  }
}

export default function App() {
  return (
    <GameProvider>
      <div className="app-shell">
        <div className="rink-bg" aria-hidden="true" />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <main className="app-content" id="main" tabIndex={-1}>
          <ScreenRouter />
        </main>
        <Analytics />
        <SpeedInsights />
      </div>
    </GameProvider>
  );
}
