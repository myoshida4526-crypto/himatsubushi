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

test('トップから4ゲーム・プレイ記録・設定を開き、戻れる', async ({ page }) => {
  await page.goto('./')
  for (const name of ['数独', '駐車場脱出パズル', 'ウォーターソートパズル', 'クイズ', 'プレイ記録', '設定']) {
    await page.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    await page.getByRole('link', { name: 'ホームへ戻る' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ひまつぶし')
  }
  await page.getByRole('link', { name: '設定' }).click()
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ひまつぶし')
})

test('明暗は端末に従って始まり、切り替えは再読み込み後も残る', async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('./#/settings')
  await expect(page.getByRole('radio', { name: 'ダーク' })).toBeChecked()
  const dark = await background()
  await page.getByText('ライト', { exact: true }).click()
  const light = await background()
  expect(light).not.toBe(dark)
  await page.reload()
  await expect(page.getByRole('radio', { name: 'ライト' })).toBeChecked()
  expect(await background()).toBe(light)
})

test('効果音は初期OFFで、ONにしたときだけ音を使う', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { audioCount: number; AudioContext: typeof AudioContext }
    w.audioCount = 0
    const Original = w.AudioContext
    w.AudioContext = class extends Original { constructor() { super(); w.audioCount++ } }
  })
  const count = () => page.evaluate(() => (window as unknown as { audioCount: number }).audioCount)
  await page.goto('./#/settings')
  test.skip(!(await page.evaluate(() => 'AudioContext' in window)), 'このテスト用ブラウザは音声機能を持たない')
  const sound = page.getByRole('switch', { name: '効果音' })
  await expect(sound).not.toBeChecked()
  expect(await count()).toBe(0)
  await page.getByText('効果音', { exact: true }).click()
  await expect(sound).toBeChecked()
  expect(await count()).toBe(1)
  await page.reload()
  await expect(sound).toBeChecked()
  expect(await count()).toBe(0)
})

test('ボタンは指で押しやすい大きさで、暗い画面でも横にはみ出さない', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 320, height: 568 })
  for (const hash of ['#/', '#/settings', '#/records']) {
    await page.goto('./' + hash)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    for (const box of await page.locator('a, button, label').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
      expect(box).toBeGreaterThanOrEqual(48)
    }
  }
})

test('起動した直後に移動しても、行き先の画面を表示する', async ({ page }) => {
  await page.goto('./#/settings')
  for (const [hash, title] of [['#/records', 'プレイ記録'], ['#/settings', '設定'], ['#/medals', 'メダル・称号']]) {
    await page.reload()
    await page.evaluate((to) => { location.hash = to }, hash)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
  }
})

test('どの画面でも外部と通信せず、登録・課金・個人情報の入力を求めない', async ({ page, baseURL }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (/^(https?|wss?):/.test(r.url()) && new URL(r.url()).origin !== new URL(baseURL!).origin) outside.push(r.url()) })
  const sent: string[] = []
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`) })
  for (const [hash, start] of [['', ''], ['#/settings', ''], ['#/records', ''], ['#/medals', ''], ['#/records/quiz', ''],
    ['#/game/sudoku', '4×4 やさしい'], ['#/game/parking', 'やさしい'], ['#/game/water-sort', 'やさしい'], ['#/game/quiz', '10問']]) {
    await page.goto(`./${hash}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    if (start) await page.getByRole('button', { name: start, exact: true }).click()
    await expect(page.locator('input:not([type=radio], [type=checkbox], [type=file]), textarea, iframe, form')).toHaveCount(0)
    await expect(page.locator('a[href^="http"]')).toHaveCount(0)
  }
  await page.waitForLoadState('networkidle')
  expect(outside).toEqual([])
  expect(sent).toEqual([])
  expect(await page.evaluate(() => document.cookie)).toBe('')
})
