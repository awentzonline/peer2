import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['{packages,games,arcade}/**/*.test.ts'] },
});
