import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so tests don't load the React/Tailwind plugins.
// Tests cover pure logic shared by the app, the extension and the widget server.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // Only the pure logic the tests target; React components and the
      // browser extension are not unit tested.
      include: ['src/**/*.ts', 'server/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.d.ts'],
      reporter: ['text', 'json-summary'],
      // A ratchet, not a target: set just under the baseline (about 88% lines)
      // so coverage can't quietly fall. Raise these as tests are added.
      thresholds: { statements: 85, lines: 85, functions: 87, branches: 85 },
    },
  },
});
