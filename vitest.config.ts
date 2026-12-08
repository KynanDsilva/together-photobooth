import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['shared/src/**/*.test.ts', 'server/src/**/*.test.ts', 'client/src/**/*.test.ts'],
    // Running files in parallel worker threads fails at startup on this Windows setup
    // ("failed to find the current suite"); the whole run takes about a second anyway.
    fileParallelism: false,
  },
});
