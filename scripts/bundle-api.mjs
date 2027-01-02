import { build } from 'esbuild';

/**
 * Vercel compiles each api/*.ts entry to ESM without bundling ../src.
 * Runtime then fails with ERR_MODULE_NOT_FOUND. Bundle the boards (and the
 * player pool they need) so the handlers can load them as a sibling file.
 */
await build({
  entryPoints: ['server/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: 'api/board.bundle.js',
  packages: 'external',
  logLevel: 'info',
});
