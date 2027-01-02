import type { head, list, put } from '@vercel/blob';

/** The parts of @vercel/blob the boards use. Passed in, so tests and the e2e server can swap it. */
export interface BlobSdk {
  head: typeof head;
  list: typeof list;
  put: typeof put;
  fetch?: typeof fetch;
}

export interface StoredText {
  text: string;
  etag: string;
}

/** Another request changed the blob first, or its latest copy cannot be read yet. */
export class BoardBusyError extends Error {
  constructor() {
    super('The board is busy. Try again in a moment.');
    this.name = 'BoardBusyError';
  }
}

const WRITE_TRIES = 6;
const MEMORY_MAX = 50;
const JSON_BLOB = {
  access: 'public',
  addRandomSuffix: false,
  contentType: 'application/json',
} as const;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function hasName(err: unknown, name: string): boolean {
  // Class identity is unreliable across bundles, so go by name and by message.
  if (!(err instanceof Error)) return false;
  return err.name === name || err.constructor.name === name;
}

function isNotFound(err: unknown): boolean {
  return hasName(err, 'BlobNotFoundError') || (err instanceof Error && /requested blob does not exist/i.test(err.message));
}

function isConflict(err: unknown): boolean {
  return (
    hasName(err, 'BlobPreconditionFailedError') ||
    (err instanceof Error && /precondition failed|etag mismatch/i.test(err.message))
  );
}

function plainEtag(etag: string | null | undefined): string {
  return (etag ?? '').replace(/^W\//, '').replaceAll('"', '');
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** Pads JSON with trailing spaces, so each version of a blob is longer than the last. */
function longerThan(previous: string | undefined, next: string): string {
  const short = previous === undefined ? 0 : byteLength(previous) + 1 - byteLength(next);
  return short > 0 ? next + ' '.repeat(short) : next;
}

export function createBoardStore(sdk: BlobSdk, pause: (ms: number) => Promise<void> = wait) {
  const load = sdk.fetch ?? fetch;
  /** What this instance last wrote. Saves waiting for the CDN to catch up with it. */
  const memory = new Map<string, StoredText>();

  async function headOrNull(path: string) {
    try {
      return await sdk.head(path);
    } catch (err) {
      // Only "not found" means an empty board. Any other error must not look like
      // one, or the next write would wipe the real board.
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  async function read(path: string): Promise<(StoredText & { fresh: boolean }) | null> {
    const meta = await headOrNull(path);
    if (!meta) return null;
    const known = memory.get(path);
    if (known && known.etag === meta.etag) return { ...known, fresh: true };

    const url = new URL(meta.url);
    url.searchParams.set('v', plainEtag(meta.etag));
    const res = await load(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Board read failed (${res.status})`);
    const text = await res.text();
    // The CDN can serve an overwritten blob for up to a minute. Its etag may be
    // written differently, so size decides too: `update` never saves the same size twice.
    const fresh =
      plainEtag(res.headers.get('etag')) === plainEtag(meta.etag) ||
      byteLength(text) === meta.size;
    return { text, etag: meta.etag, fresh };
  }

  /** False when someone else wrote first. */
  async function write(path: string, text: string, etag: string | null): Promise<boolean> {
    try {
      const saved = await sdk.put(
        path,
        text,
        etag ? { ...JSON_BLOB, allowOverwrite: true, ifMatch: etag } : { ...JSON_BLOB },
      );
      if (memory.size >= MEMORY_MAX) memory.clear();
      memory.set(path, { text, etag: saved.etag });
      return true;
    } catch (err) {
      if (isConflict(err)) return false;
      // Creating a blob that exists fails with a general error, so look.
      if (!etag && (await headOrNull(path))) return false;
      throw err;
    }
  }

  return {
    async readText(path: string): Promise<string | null> {
      return (await read(path))?.text ?? null;
    },

    /**
     * Read, change and save a JSON blob without losing a change made at the same time.
     * `change` may run more than once; return null from it to save nothing.
     */
    async update(path: string, change: (text: string | null) => string | null): Promise<void> {
      for (let i = 0; i < WRITE_TRIES; i++) {
        if (i) await pause(100 * 2 ** (i - 1) * (0.5 + Math.random()));
        const current = await read(path);
        if (current && !current.fresh) continue;
        const next = change(current?.text ?? null);
        if (next === null) return;
        if (await write(path, longerThan(current?.text, next), current?.etag ?? null)) return;
      }
      throw new BoardBusyError();
    },

    async replace(path: string, text: string): Promise<void> {
      await sdk.put(path, text, { ...JSON_BLOB, allowOverwrite: true });
    },

    /** Every blob under a prefix. One that cannot be read is left out. */
    async readAll(prefix: string): Promise<{ path: string; text: string }[]> {
      const { blobs } = await sdk.list({ prefix, limit: 1000 });
      const found = await Promise.all(
        blobs.map(async (blob) => {
          try {
            const res = await load(blob.url, { cache: 'no-store' });
            return res.ok ? { path: blob.pathname, text: await res.text() } : null;
          } catch {
            return null;
          }
        }),
      );
      return found.filter((f) => f !== null);
    },
  };
}

export type BoardStore = ReturnType<typeof createBoardStore>;
