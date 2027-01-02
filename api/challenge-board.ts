import { head, list, put } from '@vercel/blob';
import type { VercelRequest, VercelResponse } from '@vercel/node';

type Handler = (req: VercelRequest, res: VercelResponse) => Promise<void>;
let handler: Promise<Handler> | undefined;

/** The board itself lives in server/, bundled by scripts/bundle-api.mjs. */
async function load(): Promise<Handler> {
  const { createBoardHandler, createBoardStore } = await import('./board.bundle.js');
  const store = createBoardStore({ head, list, put });
  return createBoardHandler('challenge', () => (process.env.BLOB_READ_WRITE_TOKEN ? store : null));
}

export default async function handle(req: VercelRequest, res: VercelResponse): Promise<void> {
  handler ??= load();
  await (await handler)(req, res);
}
