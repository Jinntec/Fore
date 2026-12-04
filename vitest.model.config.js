import { defineConfig } from 'vitest/config';

// The model on its own, in plain Node: no browser and no DOM globals (`npm run test:model`).
export default defineConfig({
  test: { include: ['test-node/**/*.test.js'], environment: 'node', globals: true },
});
