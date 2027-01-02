import type { VercelRequest, VercelResponse } from '@vercel/node';
import { decodeChallengeSeed } from '../src/game/challenge';
import { utcDateKey } from '../src/game/daily';
import { sanitizeDisplayName } from '../src/game/displayName';
import {
  parsePicks,
  verifyChallengeRun,
  verifyDailyRun,
  type VerifyResult,
} from '../src/game/verifyRun';
import { BoardBusyError, type BoardStore } from './boardStore';

interface BoardEntry {
  /** Ties a browser to its entry. Never sent out: whoever knows it can post as it. */
  id: string;
  wins: number;
  losses: number;
  gradeLabel: string;
  rosterNames: string[];
  createdAt: string;
  displayName?: string;
  /** Games won before the first loss. Missing on entries from before it was kept. */
  perfectStart?: number;
}

type Json = Record<string, unknown>;
type Reply = { status: number; body: Json };

const DAILY_SHOWN = 100;
/** Far more than are shown, so a player outside the top 100 still gets only one attempt. */
const DAILY_KEPT = 2000;
const CHALLENGE_MAX = 50;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 10;
const DAY_MS = 86_400_000;

const reply = (status: number, body: Json): Reply => ({ status, body });
const reject = (error: string, status = 400) => reply(status, { error });

/** Most wins, then the longest perfect start, then whoever got there first. */
export function compareEntries(a: BoardEntry, b: BoardEntry): number {
  return (
    b.wins - a.wins ||
    (b.perfectStart ?? 0) - (a.perfectStart ?? 0) ||
    a.createdAt.localeCompare(b.createdAt)
  );
}

function publicEntries(entries: BoardEntry[], max: number) {
  return [...entries]
    .sort(compareEntries)
    .slice(0, max)
    .map((entry, i) => ({ ...entry, id: String(i + 1) }));
}

function parseBody(raw: unknown): Json {
  let value = raw;
  if (Buffer.isBuffer(value)) value = value.toString('utf8');
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' ? (value as Json) : {};
}

function parseEntry(text: string): BoardEntry | null {
  try {
    const entry = JSON.parse(text) as BoardEntry | null;
    return entry && typeof entry.wins === 'number' && typeof entry.createdAt === 'string' ? entry : null;
  } catch {
    return null;
  }
}

function makeEntry(
  id: string,
  run: Extract<VerifyResult, { ok: true }>,
  displayName: unknown,
): BoardEntry {
  const name = typeof displayName === 'string' ? sanitizeDisplayName(displayName) : null;
  return {
    id,
    wins: run.result.wins,
    losses: run.result.losses,
    gradeLabel: run.result.gradeLabel,
    perfectStart: run.result.chase.perfectStart,
    rosterNames: run.roster.map((s) => s.player?.name ?? '—'),
    createdAt: new Date().toISOString(),
    ...(name ? { displayName: name } : {}),
  };
}

function posted(entry: BoardEntry, entries: BoardEntry[], max: number): Reply {
  const rank = [...entries].sort(compareEntries).findIndex((e) => e.id === entry.id) + 1;
  return reply(200, {
    ok: true,
    rank: rank > 0 && rank <= max ? rank : null,
    wins: entry.wins,
    losses: entry.losses,
    gradeLabel: entry.gradeLabel,
  });
}

/** The fields both boards check the same way. */
function readRun(
  body: Json,
  verify: (picks: NonNullable<ReturnType<typeof parsePicks>>) => VerifyResult,
): BoardEntry | Reply {
  const id = typeof body.id === 'string' ? body.id : '';
  if (!ID_RE.test(id)) return reject('Invalid id');
  const picks = parsePicks(body.picks);
  if (!picks) return reject('Missing or malformed picks');
  const run = verify(picks);
  if (!run.ok) return reject(`Run rejected: ${run.error}`);
  return makeEntry(id, run, body.displayName);
}

function dailyEntries(text: string | null, dateKey: string): BoardEntry[] {
  if (text === null) return [];
  const data = JSON.parse(text) as { entries?: BoardEntry[] };
  if (!Array.isArray(data.entries)) throw new Error(`Daily board ${dateKey} is unreadable`);
  return data.entries;
}

const dailyPath = (dateKey: string) => `daily-boards/${dateKey}.json`;

async function getDaily(query: Json, store: BoardStore): Promise<Reply> {
  const dateKey = String(query.date ?? '');
  if (!DATE_RE.test(dateKey)) return reject('Invalid date');
  const entries = dailyEntries(await store.readText(dailyPath(dateKey)), dateKey);
  return reply(200, { dateKey, entries: publicEntries(entries, DAILY_SHOWN) });
}

async function postDaily(body: Json, store: BoardStore): Promise<Reply> {
  const dateKey = typeof body.dateKey === 'string' ? body.dateKey : '';
  if (!DATE_RE.test(dateKey)) return reject('Invalid dateKey');
  if (dateKey !== utcDateKey() && dateKey !== utcDateKey(new Date(Date.now() - DAY_MS))) {
    return reject('Board is closed for that date');
  }
  const run = readRun(body, (picks) => verifyDailyRun(dateKey, picks));
  if ('status' in run) return run;

  let result: Reply | null = null;
  await store.update(dailyPath(dateKey), (text) => {
    const entries = dailyEntries(text, dateKey);
    // One attempt a day: a repeat post gets the first result back.
    const first = entries.find((e) => e.id === run.id);
    if (first) {
      result = posted(first, entries, DAILY_KEPT);
      return null;
    }
    const next = [...entries, run].sort(compareEntries);
    result = posted(run, next, DAILY_KEPT);
    return JSON.stringify({ dateKey, entries: next.slice(0, DAILY_KEPT) });
  });
  return result!;
}

const challengePrefix = (code: string) => `challenge-boards/${code}/`;

async function readChallenge(code: string, store: BoardStore): Promise<BoardEntry[]> {
  const blobs = await store.readAll(challengePrefix(code));
  return blobs.map((b) => parseEntry(b.text)).filter((e) => e !== null);
}

async function getChallenge(query: Json, store: BoardStore): Promise<Reply> {
  const code = String(query.code ?? '').toUpperCase();
  if (decodeChallengeSeed(code) == null) return reject('Invalid code');
  return reply(200, { code, entries: publicEntries(await readChallenge(code, store), CHALLENGE_MAX) });
}

async function postChallenge(body: Json, store: BoardStore): Promise<Reply> {
  const code = typeof body.code === 'string' ? body.code.toUpperCase() : '';
  const seed = decodeChallengeSeed(code);
  if (seed == null) return reject('Invalid code');
  const run = readRun(body, (picks) => verifyChallengeRun(seed, picks));
  if ('status' in run) return run;

  // One blob per player, so two posts cannot collide. A rematch replaces your own.
  await store.replace(`${challengePrefix(code)}id/${run.id}.json`, JSON.stringify(run));
  const others = (await readChallenge(code, store)).filter((e) => e.id !== run.id);
  return posted(run, [...others, run], CHALLENGE_MAX);
}

const BOARDS = {
  daily: { get: getDaily, post: postDaily },
  challenge: { get: getChallenge, post: postChallenge },
};

export function createBoardHandler(
  board: keyof typeof BOARDS,
  getStore: () => BoardStore | null,
) {
  const hits = new Map<string, number[]>();

  const rateLimited = (req: VercelRequest): boolean => {
    const fwd = req.headers['x-forwarded-for'];
    const key = ((Array.isArray(fwd) ? fwd[0] : fwd) ?? 'unknown').split(',')[0]!.trim();
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    recent.push(now);
    if (hits.size > 5000) hits.clear();
    hits.set(key, recent);
    return recent.length > RATE_LIMIT_MAX;
  };

  const respond = async (req: VercelRequest): Promise<Reply> => {
    const store = getStore();
    if (!store) return reply(503, { error: 'Shared board not configured', entries: [] });
    try {
      if (req.method === 'GET') return await BOARDS[board].get(req.query, store);
      if (req.method !== 'POST') return reject('Method Not Allowed', 405);
      if (rateLimited(req)) return reject('Too many submissions', 429);
      return await BOARDS[board].post(parseBody(req.body), store);
    } catch (err) {
      if (err instanceof BoardBusyError) return reject(err.message, 503);
      console.error(`[api/${board}]`, err);
      return reject('The shared board is unavailable right now', 500);
    }
  };

  return async (req: VercelRequest, res: VercelResponse): Promise<void> => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    const { status, body } = await respond(req);
    res.status(status).json(body);
  };
}
