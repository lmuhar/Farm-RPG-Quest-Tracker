import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so tests don't load the React/Tailwind plugins.
// Tests cover logic shared by the app, the extension and the widget server, plus the sync hook (per-file happy-dom).
export default defineConfig({
  // virtual:quest-descriptions only exists in the app build (vite.config.ts).
  // Tests that reach it mock it; this just lets the import resolve.
  plugins: [{
    name: 'quest-descriptions-stub',
    resolveId: (id) => (id === 'virtual:quest-descriptions' ? '\0' + id : null),
    load: (id) => (id === '\0virtual:quest-descriptions' ? 'export default {}' : null),
  }],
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
      // A ratchet, not a target: set just under main's coverage (statements
      // 99.51, lines 100, functions 99.73, branches 97.83) so it can't quietly
      // fall. Raise these as tests are added, in the same PR; never lower them
      // (see CLAUDE.md).
      thresholds: { statements: 99.55, lines: 99.9, functions: 99.9, branches: 97.5 },
    },
  },
});
