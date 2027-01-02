// @vitest-environment node
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POSITIONS } from '../src/config/constants';
import { PLAYERS } from '../src/data/players';
import { setPool } from '../src/data/pool';
import { decodeChallengeSeed } from '../src/game/challenge';
import { utcDateKey } from '../src/game/daily';
import { spinForRound } from '../src/game/draftSequence';
import { getAvailablePlayers } from '../src/game/spin';
import type { SubmittedPick } from '../src/game/verifyRun';
import { createBoardHandler } from './boards';
import { createBoardStore } from './boardStore';
import { createMemoryBlob } from './memoryBlob';

setPool(PLAYERS);

const CODE = 'ABCD23';
const today = utcDateKey();
const noWait = () => Promise.resolve();

/** A legal set of picks; `choice` varies which player is taken. */
function legalPicks(mode: 'daily' | 'challenge', choice = 0): SubmittedPick[] {
  const picks: SubmittedPick[] = [];
  for (let round = 1; round <= POSITIONS.length; round++) {
    const open = POSITIONS.filter((p) => !picks.some((k) => k.position === p));
    const drafted = new Set(picks.map((p) => p.playerId));
    const spin = spinForRound({
      mode,
      round,
      randSeed: mode === 'challenge' ? decodeChallengeSeed(CODE)! : 0,
      dateKey: today,
      openPositions: open,
      drafted,
    });
    const pool = getAvailablePlayers(spin, open, drafted);
    const player = pool[choice % pool.length]!;
    picks.push({ playerId: player.id, position: player.positions.find((p) => open.includes(p))! });
  }
  return picks;
}

let blob: ReturnType<typeof createMemoryBlob>;

function client(board: 'daily' | 'challenge', sdk = blob.sdk) {
  const store = createBoardStore(sdk, noWait);
  const handler = createBoardHandler(board, () => store);
  let caller = 0;
  return async (
    method: string,
    data: Record<string, unknown>,
    ip = `10.0.0.${++caller}`,
  ): Promise<{ status: number; body: any }> => {
    const out = { status: 0, body: undefined as any };
    const res = {
      setHeader: () => res,
      status: (code: number) => ((out.status = code), res),
      json: (body: unknown) => ((out.body = JSON.parse(JSON.stringify(body))), res),
      end: () => res,
    };
    await handler(
      { method, query: data, body: data, headers: { 'x-forwarded-for': ip } } as unknown as VercelRequest,
      res as unknown as VercelResponse,
    );
    return out;
  };
}

beforeEach(() => {
  blob = createMemoryBlob();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('daily board', () => {
  const post = (id: string, choice = 0) => ({ dateKey: today, id, picks: legalPicks('daily', choice) });

  it('keeps every result when many people post at once', async () => {
    // Separate clients stand in for separate server instances.
    const replies = await Promise.all(
      Array.from({ length: 4 }, (_, i) => client('daily')('POST', post(`p${i}`, i))),
    );
    expect(replies.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const { body } = await client('daily')('GET', { date: today });
    expect(body.entries).toHaveLength(4);
  });

  it('keeps the first attempt when the same player posts again', async () => {
    const call = client('daily');
    const first = await call('POST', post('me', 0));
    const again = await call('POST', post('me', 3));
    expect(again.body).toEqual(first.body);
    expect((await call('GET', { date: today })).body.entries).toHaveLength(1);
  });

  it('never sends out the ids that let a browser claim its entry', async () => {
    const call = client('daily');
    await call('POST', post('secret_id'));
    const { body } = await call('GET', { date: today });
    expect(JSON.stringify(body)).not.toContain('secret_id');
    expect(body.entries[0].id).toBe('1');
    expect(body.entries[0].perfectStart).toBeTypeOf('number');
  });

  it('does not wipe the board when a read fails', async () => {
    await client('daily')('POST', post('a'));
    const before = [...blob.blobs.values()];
    for (const broken of [
      { ...blob.sdk, head: () => Promise.reject(new Error('timeout')) },
      { ...blob.sdk, fetch: () => Promise.resolve(new Response('oops', { status: 502 })) },
      { ...blob.sdk, fetch: () => Promise.resolve(new Response('{"entries":1}')) },
    ]) {
      const failed = await client('daily', broken as never)('POST', post('b', 1));
      expect(failed.status).toBeGreaterThanOrEqual(500);
      expect(failed.body.error).not.toContain('timeout');
    }
    expect([...blob.blobs.values()]).toEqual(before);
  });

  it('refuses to build on an old copy, and accepts the post once it is gone', async () => {
    blob.setCdnLag(true);
    await client('daily')('POST', post('a'));
    const sameServer = client('daily');
    await sameServer('POST', post('b', 1));
    // The server that wrote last knows the latest board without the CDN.
    expect((await sameServer('POST', post('c', 2))).status).toBe(200);
    // Another server only sees the old copy.
    const other = client('daily');
    expect((await other('POST', post('d', 3))).status).toBe(503);
    blob.setCdnLag(false);
    expect((await other('POST', post('d', 3))).status).toBe(200);
    expect((await other('GET', { date: today })).body.entries).toHaveLength(4);
  });

  it('remembers an attempt that is not in the top 100', async () => {
    const entries = Array.from({ length: 100 }, (_, i) => ({
      id: `top${i}`,
      wins: 82,
      losses: 0,
      gradeLabel: 'PERFECTION',
      rosterNames: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    }));
    blob.blobs.set(`daily-boards/${today}.json`, {
      text: JSON.stringify({ dateKey: today, entries }),
      etag: '"seed"',
    });
    const call = client('daily');
    const first = await call('POST', post('late', 0));
    expect(first.body.rank).toBe(101);
    expect((await call('POST', post('late', 3))).body).toEqual(first.body);
    expect((await call('GET', { date: today })).body.entries).toHaveLength(100);
  });

  it('never saves two versions of a blob with the same size', async () => {
    const store = createBoardStore(blob.sdk, noWait);
    const sizes: number[] = [];
    for (const value of ['"long value"', '"abc"', '"xyz"', '"a longer value"']) {
      await store.update('x.json', () => value);
      const saved = blob.blobs.get('x.json')!.text;
      expect(JSON.parse(saved)).toBe(JSON.parse(value));
      sizes.push(saved.length);
    }
    expect(new Set(sizes).size).toBe(4);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
  });

  it('rejects closed dates, bad ids and runs that could not have been drafted', async () => {
    const call = client('daily');
    const good = post('x');
    const bad = [
      { ...good, dateKey: '2020-01-01' },
      { ...good, dateKey: 'nope' },
      { ...good, id: '../etc' },
      { ...good, picks: [] },
      { ...good, picks: [...good.picks.slice(0, 5), good.picks[0]] },
    ];
    for (const body of bad) expect((await call('POST', body)).status).toBe(400);
    expect((await call('GET', { date: 'nope' })).status).toBe(400);
    expect((await call('DELETE', {})).status).toBe(405);
    expect(blob.blobs.size).toBe(0);
  });

  it('limits how often one address can post', async () => {
    const call = client('daily');
    for (let i = 0; i < 10; i++) expect((await call('POST', {}, '1.1.1.1')).status).toBe(400);
    expect((await call('POST', {}, '1.1.1.1')).status).toBe(429);
    expect((await call('POST', {}, '2.2.2.2')).status).toBe(400);
  });

  it('says so when no storage is set up', async () => {
    const handler = createBoardHandler('daily', () => null);
    const status = vi.fn(() => ({ json: () => {} }));
    await handler(
      { method: 'GET', query: {}, headers: {} } as never,
      { setHeader: () => {}, status } as never,
    );
    expect(status).toHaveBeenCalledWith(503);
  });
});

describe('challenge board', () => {
  const post = (id: string, choice = 0) => ({ code: CODE, id, picks: legalPicks('challenge', choice) });

  it('ranks everyone on the code, and a rematch replaces your own run', async () => {
    const call = client('challenge');
    await call('POST', { ...post('host', 0), displayName: 'Host Skate' });
    await call('POST', { ...post('guest', 2), displayName: 'Guest Skate' });
    const again = await call('POST', { ...post('host', 4), displayName: 'Host Skate' });
    expect(again.status).toBe(200);
    const { body } = await call('GET', { code: CODE.toLowerCase() });
    expect(body.entries).toHaveLength(2);
    expect(body.entries[again.body.rank - 1]).toMatchObject({
      displayName: 'Host Skate',
      wins: again.body.wins,
    });
    expect(JSON.stringify(body)).not.toMatch(/"(host|guest)"/);
  });

  it('rejects an invalid code', async () => {
    expect((await client('challenge')('GET', { code: '!!' })).status).toBe(400);
    expect((await client('challenge')('POST', { ...post('a'), code: '!' })).status).toBe(400);
  });
});
