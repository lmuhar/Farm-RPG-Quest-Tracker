import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so tests don't load the React/Tailwind plugins.
// Tests cover pure logic shared by the app, the extension and the widget server.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
  },
});
