import { BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';
import type { BlobSdk } from './boardStore';

/** An in-memory stand-in for @vercel/blob, for tests and the end-to-end server. Never deployed. */
export function createMemoryBlob() {
  const blobs = new Map<string, { text: string; etag: string }>();
  /** Old copies the pretend CDN keeps serving, as the real one can for a minute. */
  const stale = new Map<string, { text: string; etag: string }>();
  let version = 0;
  let cdnLags = false;
  const url = (path: string) => `https://blob.test/${path}`;
  const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

  const sdk = {
    async head(path: string) {
      await turn();
      const blob = blobs.get(path);
      if (!blob) throw new BlobNotFoundError();
      return { url: url(path), pathname: path, etag: blob.etag, size: Buffer.byteLength(blob.text) };
    },
    async put(path: string, text: string, opts: { allowOverwrite?: boolean; ifMatch?: string }) {
      await turn();
      const existing = blobs.get(path);
      if (opts.ifMatch && existing?.etag !== opts.ifMatch) throw new BlobPreconditionFailedError();
      if (existing && !opts.allowOverwrite) throw new Error('This blob already exists');
      if (existing && cdnLags) stale.set(path, existing);
      const etag = `"v${++version}"`;
      blobs.set(path, { text, etag });
      return { url: url(path), pathname: path, etag };
    },
    async list({ prefix = '' }: { prefix?: string }) {
      await turn();
      return {
        hasMore: false,
        blobs: [...blobs.keys()]
          .filter((path) => path.startsWith(prefix))
          .map((path) => ({ url: url(path), pathname: path })),
      };
    },
    async fetch(input: string | URL) {
      await turn();
      const path = decodeURIComponent(new URL(input).pathname.slice(1));
      const blob = stale.get(path) ?? blobs.get(path);
      return blob
        ? new Response(blob.text, { headers: { etag: blob.etag } })
        : new Response(null, { status: 404 });
    },
  } as unknown as BlobSdk;

  return {
    sdk,
    blobs,
    setCdnLag(on: boolean) {
      cdnLags = on;
      if (!on) stale.clear();
    },
  };
}
