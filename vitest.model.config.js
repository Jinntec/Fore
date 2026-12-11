import { defineConfig } from 'vitest/config';

// The model on its own, in plain Node: no browser and no DOM globals (`npm run test:model`).
//
// The property tests (test-node/model-properties.test.js) generate cases for as long as FC_RUNS says
// and take longer on a slow machine, eg. a CI runner: the timeout grows with the number of runs.
const runs = Number(process.env.FC_RUNS ?? 300);

export default defineConfig({
  test: {
    include: ['test-node/**/*.test.js'],
    environment: 'node',
    globals: true,
    testTimeout: 120000 + runs * 100,
  },
});
