import { defineConfig, devices } from '@playwright/test'

// E2E_BASE_URL を指定すると、手元のサーバーではなく公開済みのURLを検証する。
const published = process.env.E2E_BASE_URL

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { baseURL: published ?? 'http://localhost:4173/himatsubushi/' },
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
    { name: 'pc', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: published ? undefined : [
    { command: 'npm run preview', url: 'http://localhost:4173/himatsubushi/', reuseExistingServer: false },
    { command: 'npm run harness', url: 'http://localhost:4174/', reuseExistingServer: false },
  ],
})
