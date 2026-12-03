import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

// Unit tests run in a real Chrome (Vitest browser mode, served by Vite).
// `npm test` is headless; `npm test -- --browser.headless=false` shows the browser.
// @open-wc/testing reaches for the socket of @web/dev-server (for its snapshot commands, which no test
// here uses). Vite has to be able to resolve the import, even though it is wrapped in a try/catch.
const WEB_DEV_SERVER_SOCKET = '/__web-dev-server__web-socket.js';
const withoutWebDevServer = {
  name: 'fore:without-web-dev-server',
  resolveId: id => (id === WEB_DEV_SERVER_SOCKET ? `\0${WEB_DEV_SERVER_SOCKET}` : null),
  load: id =>
    id === `\0${WEB_DEV_SERVER_SOCKET}`
      ? 'export const sendMessageWaitForResponse = undefined;'
      : null,
};

export default defineConfig({
  plugins: [withoutWebDevServer],
  // a request for something that does not exist has to fail, not get an index page
  appType: 'mpa',
  // pre-bundled up front: discovering one in the middle of a run reloads the page under the tests
  optimizeDeps: {
    include: ['@open-wc/testing', 'chai', 'fontoxpath', 'sinon'],
  },
  test: {
    include: ['test/**/*.test.js'],
    // `describe`, `it`, `beforeEach`, ... without imports
    globals: true,
    // tests that fetch external instances need more than the default on a loaded machine
    testTimeout: 10000,
    hookTimeout: 10000,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({
        // the installed Chrome: no browser download needed, locally or on the CI runners
        launchOptions: { channel: process.env.CHROME_CHANNEL || 'chrome' },
      }),
      instances: [{ browser: 'chromium' }],
      screenshotFailures: false,
    },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js', 'index.js'],
      reporter: ['json'],
      reportOnFailure: true,
    },
  },
});
