import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../../vitest.config.js';

// The same form in the real Fore, in Chrome, to compare with the Node spike.
const config = mergeConfig(base, defineConfig({}));
config.test.include = ['spike/model/**/*.browser.js'];
export default config;
