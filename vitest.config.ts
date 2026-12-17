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
      // A ratchet, not a target: set just under the baseline (about 98% lines)
      // so coverage can't quietly fall. Raise these as tests are added.
      thresholds: { statements: 95, lines: 95, functions: 94, branches: 92 },
    },
  },
});
