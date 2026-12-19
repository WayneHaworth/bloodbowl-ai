import { defineConfig } from 'vitest/config';

// Pages serves the site from /bloodbowl-ai/.
export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/bloodbowl-ai/' : '/',
  test: {
    include: ['src/**/*.test.ts'],
  },
});
