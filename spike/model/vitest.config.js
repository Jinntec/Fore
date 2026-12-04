import { defineConfig } from 'vitest/config';

// The spike runs in plain Node: no DOM globals unless a test provides them.
export default defineConfig({
  test: { include: ['spike/model/**/*.spike.js'], environment: 'node', globals: true },
});
