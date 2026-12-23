import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { urls } from './ports.mjs';

const repoRoot = path.resolve(__dirname, '..');

export default defineConfig({
  testDir: './viewer',
  outputDir: path.join(repoRoot, 'test-results'),
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  reporter: process.env.CI
    ? [['line'], ['html', { open: 'never', outputFolder: path.join(repoRoot, 'playwright-report') }]]
    : [['list'], ['html', { open: 'never', outputFolder: path.join(repoRoot, 'playwright-report') }]],
  use: {
    baseURL: urls.viewer,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: process.env.SITMUN_E2E_VIDEO === '1' ? 'on' : 'retain-on-failure',
    // Password/catalog/proxy flows need the viewer SW for middleware + proxy_token.
    serviceWorkers: 'allow',
  },
  webServer: [
    {
      command: 'pnpm run e2e:backend',
      cwd: repoRoot,
      url: `${urls.backend}/api/dashboard/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
    {
      command: 'pnpm run e2e:wms-stub',
      cwd: repoRoot,
      url: `${urls.wmsStub}/health`,
      timeout: 30_000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      command: 'pnpm run e2e:wmts-stub',
      cwd: repoRoot,
      url: `${urls.wmtsStub}/health`,
      timeout: 30_000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      // e2e-proxy waits for backend health before bootRun (parallel webServers).
      command: 'pnpm run e2e:proxy',
      cwd: repoRoot,
      url: `${urls.proxy}/actuator/health`,
      timeout: 300_000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
    {
      command: 'pnpm run e2e:viewer:app',
      cwd: repoRoot,
      url: urls.viewer,
      timeout: 420_000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
  ],
  projects: [
    {
      name: 'viewer-setup',
      testMatch: /setup\/.*\.setup\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-public',
      testMatch: /(public-access|language-chrome)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: {
        ...devices['Desktop Chrome'],
        // Public SPA routes only: a stale SW can serve Not found for /auth/login.
        // Cache-Control no-store on HTML (viewer serve-e2e) is the other half.
        serviceWorkers: 'block',
      },
    },
    {
      name: 'viewer-territory',
      testMatch: /territory-information\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'], serviceWorkers: 'block' },
    },
    {
      name: 'viewer-embedded',
      testMatch: /embedded-map\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-password',
      testMatch: /(password-access|profile-positions|restricted-share-link|sitna-offline-cache|login-limit|provider-login-refused)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-catalog',
      testMatch: /(?:layer-catalog|folder-catalog-info)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-legend',
      testMatch: /legend\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-basemap',
      testMatch: /basemap-none\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-language',
      testMatch: /language-reload-warning\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-scale',
      testMatch: /scale-controls\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-toolbar',
      testMatch: /(?:navigation-bar-collapse|map-extent-history)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-share-3d',
      testMatch: /(?:share-3d-camera|threed-view)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-broken-background',
      testMatch: /broken-background\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-overview',
      testMatch: /overview-map-(?:wmts|proxy|layer)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-elevation-streetview',
      testMatch: /(?:elevation-services|street-view-key)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-mia',
      testMatch: /mia-(?:render|sql-coordinates)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-print',
      testMatch: /(?:print-map|task-ui-schema-profile)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-wfs-edit',
      testMatch: /(?:wfs-edit-write-access|layer-field-settings(?:-geoserver)?|wfs-query-(?:results|geoserver))\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-gfi',
      testMatch: /gfi-html-embed\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-gfi-fields',
      testMatch: /gfi-(?:field-list|node-consultable|shared-service-parameters|info-controls)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-parameters',
      testMatch: /(?:parameter-scope|proxy-request-policy|application-maintenance)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-sql-query',
      testMatch: /(sql-query-binding|locator-api-search|api-task-json-body|task-title)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-shapefile',
      testMatch: /shapefile-import\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-data-loader',
      testMatch: /data-loader-suggestions\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-search',
      testMatch: /search-(ign|ign-inspire|layer|proxy)\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-styles',
      testMatch: /layer-styles\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-unknown-layer',
      testMatch: /unknown-layer-name\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'viewer-redirect',
      testMatch: /redirected-capabilities\.spec\.ts/,
      dependencies: ['viewer-setup'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
