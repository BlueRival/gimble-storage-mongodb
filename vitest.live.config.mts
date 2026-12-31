import { defineConfig } from 'vitest/config';

// The live tests, run against a real MongoDB by `npm run test:live`. Never part of `npm test`.
export default defineConfig({
  cacheDir: '.cache/vite',
  test: {
    include: ['test/live/**/*.test.ts'],
    environment: 'node',
  },
});
