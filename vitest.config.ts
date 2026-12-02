import { configDefaults, defineConfig } from 'vitest/config';

// The browser checks under tests/site/ are Playwright specs. Keep them out of
// the Vitest run, which owns the rest of the suite.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, 'tests/site/**'],
  },
});
