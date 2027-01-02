import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['server/**/*.test.ts', 'src/**/*.test.ts'],
  },
});
