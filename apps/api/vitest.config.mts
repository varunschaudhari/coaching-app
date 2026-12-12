import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each database test file creates and migrates its own database.
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
