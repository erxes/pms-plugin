import { defineConfig, devices } from '@playwright/test';
import { OWNER_STATE, type PluginOptions } from './fixtures.ts';

// The stack under test: deploy/docker-compose.yml, as CI starts it. A local run on other
// ports sets E2E_BASE_URL and E2E_PLUGIN_URL to the stack's UI_PORT and PMS_PORT.
const { CI, E2E_BASE_URL, E2E_PLUGIN_URL } = process.env;

const pluginURL = E2E_PLUGIN_URL ?? 'http://localhost:3399';

/**
 * Daily flows in Chromium against core's web with this plugin installed, on a fresh
 * database. The setup project creates the organisation and a hotel through the APIs; every
 * spec reuses its owner session. The flows run in the light theme; every page opens in the
 * dark theme too (pages.spec.ts), so axe checks contrast in both.
 */
export default defineConfig<object, PluginOptions>({
  testDir: '.',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(CI),
  workers: CI ? 4 : 2,
  reporter: CI ? [['github'], ['list']] : 'list',
  // Core's stack is a dozen containers on one machine; a page waits on several of them,
  // and a flow (book, check in, settle, check out) visits many pages.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: E2E_BASE_URL ?? 'http://localhost:8080',
    pluginURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // The manifest gives browsers the plugin as http://pms:<port>, its name on the stack's
    // network; the stack publishes it on this host.
    launchOptions: { args: ['--host-resolver-rules=MAP pms 127.0.0.1'] },
  },
  projects: [
    { name: 'setup', testMatch: 'owner.setup.ts' },
    ...(
      [
        { colorScheme: 'light', testMatch: '*.spec.ts' },
        { colorScheme: 'dark', testMatch: 'pages.spec.ts' },
      ] as const
    ).map(({ colorScheme, testMatch }) => ({
      name: colorScheme,
      testMatch,
      dependencies: ['setup'],
      use: {
        ...devices['Desktop Chrome'],
        colorScheme,
        storageState: OWNER_STATE,
      },
    })),
  ],
});
