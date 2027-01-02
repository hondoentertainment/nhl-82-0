import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { createBoardHandler, createBoardStore } from '../server';
import { createMemoryBlob } from '../server/memoryBlob';

/**
 * Serves the built app with the real board handlers, kept in memory, so the
 * end-to-end tests cover the shared boards without touching production.
 */
const PORT = Number(process.env.PORT ?? 4173);
const DIST = join(process.cwd(), 'dist');
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

const store = createBoardStore(createMemoryBlob().sdk);
const boards = {
  '/api/daily': createBoardHandler('daily', () => store),
  '/api/challenge-board': createBoardHandler('challenge', () => store),
};
let caller = 0;

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  const board = boards[url.pathname as keyof typeof boards];
  if (board) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    // Every test shares one address, so each request poses as its own visitor.
    req.headers['x-forwarded-for'] = `test-${++caller}`;
    const request = Object.assign(req, {
      query: Object.fromEntries(url.searchParams),
      body: Buffer.concat(chunks),
    });
    const response = Object.assign(res, {
      status(code: number) {
        res.statusCode = code;
        return response;
      },
      json(body: unknown) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
        return response;
      },
    });
    await board(request as never, response as never);
    return;
  }

  const path = normalize(decodeURIComponent(url.pathname));
  const file = extname(path) ? path : '/index.html';
  try {
    const content = await readFile(join(DIST, file));
    res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.end(content);
  } catch {
    res.statusCode = 404;
    res.end();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}`));
