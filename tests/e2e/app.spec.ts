import { chromium, expect, test, type Page } from '@playwright/test'

const waitUntilOfflineReady = (page: Page) =>
  expect(page.getByTestId('offline-status')).toHaveText('オフラインで起動できます', { timeout: 30_000 })

test('公開パスで起動し、名称・版・開発元を表示する', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`) })
  await page.goto('./')
  await expect(page).toHaveTitle('ひまつぶし')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ひまつぶし')
  await expect(page.getByText('Ver.1.0')).toBeVisible()
  await expect(page.getByText('マルヨシ技興')).toBeVisible()
  expect(problems).toEqual([])
})

test('幅320pxでも横スクロールが生じない', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('ホーム画面追加に必要な情報と画像が揃っている', async ({ page, request }) => {
  await page.goto('./')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifestUrl = new URL(href!, page.url())
  const manifest = await (await request.get(manifestUrl.href)).json()
  const scope = new URL('./', page.url()).pathname
  expect(manifest).toMatchObject({
    name: 'ひまつぶし', short_name: 'ひまつぶし', lang: 'ja',
    display: 'standalone', orientation: 'portrait',
    id: scope, start_url: scope, scope,
  })
  expect(manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`)).toEqual([
    '192x192 any', '512x512 any', '512x512 maskable',
  ])
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  for (const src of [...manifest.icons.map((i: { src: string }) => i.src), apple]) {
    const res = await request.get(new URL(src, manifestUrl).href)
    expect(res.status(), src).toBe(200)
    expect(res.headers()['content-type']).toBe('image/png')
  }
})

test('初回読み込み後、ブラウザを終了して通信を切っても起動する', async ({ browserName, baseURL }, info) => {
  test.skip(browserName !== 'chromium', '永続プロファイルでの検証はChromiumで行う')
  const profile = info.outputPath('profile')
  const online = await chromium.launchPersistentContext(profile)
  const first = online.pages()[0]
  await first.goto(baseURL!)
  await waitUntilOfflineReady(first)
  await online.close()

  const offline = await chromium.launchPersistentContext(profile, { offline: true })
  const page = offline.pages()[0]
  await page.goto(baseURL!)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ひまつぶし')
  await waitUntilOfflineReady(page)
  // 対照:保存対象外のURLは失敗する(=本当に通信が切れている)
  const uncached = await page.evaluate(() =>
    fetch('./not-cached.txt', { cache: 'no-store' }).then(() => 'reached', () => 'blocked'))
  expect(uncached).toBe('blocked')
  const icon = await page.evaluate(() =>
    fetch(document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')!.href).then((r) => r.status))
  expect(icon).toBe(200)
  await offline.close()
})
