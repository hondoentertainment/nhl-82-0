# 82-0

Draft NHL legends across random franchises and decades, fill six positions, and chase a perfect **82-0** season.

Fan-made. Not affiliated with the NHL.

**Play:** [nhl82.vercel.app](https://nhl82.vercel.app)

## Modes

- **Classic** — stats on, team/decade skips, local leaderboard (70+ wins)
- **Ice IQ** — blind draft: no stats, tiers, or Hall of Fame badges
- **Salary Cap** — $88M soft cap; tier + HOF set salaries
- **One Franchise** — lock a club, spin decades only
- **Era Lock** — lock a decade, spin franchises only
- **Toughest Team** — penalty minutes and sandpaper drive the sim
- **Ironman** — Classic rules, no skips, redraws, or undo
- **Four Nations** — Canada, USA, Sweden, Finland only
- **Daily Challenge** — same UTC-seeded spins, no skips, verified global board via `/api/daily`
- **Challenge a friend** — shareable codes / `/c/CODE` links, rematch board via `/api/challenge-board`

## After the draft

The roster decides the record, then the 82 play out one game at a time until the first loss: that is the **chase**. `src/game/schedule.ts` orders the wins and losses from the roster alone, so the server and every friend see the same season. Career keeps your best perfect start and longest win streak, and board ties on wins go to the longer perfect start. Share text and the share card leave out your picks in Daily and Challenge, where everyone gets the same spins.

Matching sweaters or decades on the first line or D-pair add a small **chemistry** bonus, and the draft says when a spin can make one. A short **season tape** lists headline games (shutouts, blowouts, one-goal, overtime) on the result screen and in the Career log. 44+ wins also run a Stanley Cup — Daily and Challenge still post the regular-season record.

Defencemen are rated against defencemen, and Toughest Team and Salary Cap are scored against what a well-drafted roster reaches in that mode. `src/game/balance.test.ts` plays seeded drafts to keep 82-0 rare but reachable. The result screen also shows the best six your spins could have made (not in Challenge or Salary Cap).

## Career

An unfinished draft is kept on the device and can be resumed from Home; Daily resumes its one attempt.

Local career stats, daily streaks, a season log, unlockable achievements, and an optional board name live on the Career screen (this device only). Search the encyclopedia from Home to practice Ice IQ.

## Local

```bash
npm install
npm run dev
```

```bash
npm test          # Vitest unit tests
npm run test:e2e  # Playwright (builds, then serves the app and boards from memory)
npm run test:all  # unit + e2e
```

## Shared boards

Uses [Vercel Blob](https://vercel.com/docs/storage/vercel-blob). Production needs `BLOB_READ_WRITE_TOKEN`. Without it, Daily still plays locally; the global board returns unavailable.

The board code is in `server/` and is bundled into `api/board.bundle.js` at build time, because Vercel does not bundle files outside `api/`. The server replays every draft before it accepts a record. Daily is one file per day, saved only if nobody else changed it since it was read, and a player's first post stands. The end-to-end tests run the same handlers on an in-memory store (`e2e/server.ts`).

## Stack

Vite · React · TypeScript · Vercel serverless (`api/`) · PWA · client-only game logic
