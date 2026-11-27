import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.spec.ts'],
    typecheck: {
      include: ['test/**/*.test-d.ts'],
    },
  },
});
