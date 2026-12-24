// 全パズル共通の流れを、3回押すとクリアになるテスト用ゲームで確かめる。
import { chromium, expect, test } from '@playwright/test'
import { HARNESS_URL, read, savedState, tap, taps, totals } from './harness.ts'

test.skip(!!process.env.E2E_BASE_URL, 'テスト用ゲームは公開版に含まれない')

test.beforeEach(async ({ page }) => { await page.goto(HARNESS_URL) })

test('途中で再読み込みしても、続きから再開できる', async ({ page }) => {
  await expect(page.getByRole('button', { name: '続きから' })).toHaveCount(0)
  await page.getByRole('button', { name: 'ふつう' }).click()
  await tap(page, 2)
  await expect(taps(page)).toHaveText('2')
  await page.reload()
  await page.getByRole('button', { name: /続きから.*ふつう/ }).click()
  await expect(taps(page)).toHaveText('2')
})

test('クリアすると時間と累計を示し、続けて次の問題へ進める', async ({ page }) => {
  await page.getByRole('button', { name: 'やさしい' }).click()
  await tap(page, 3)
  const result = page.getByRole('region', { name: 'クリア' })
  await expect(result).toContainText(/プレイ時間\s*\d+秒/)
  await expect(result).toContainText(/累計クリア数.*1回/)
  await expect(result).toContainText(/押した回数\s*3回/)
  await expect(result.getByRole('link', { name: 'ホームに戻る' })).toBeVisible()
  await page.getByRole('button', { name: '次の問題' }).click()
  await expect(taps(page)).toHaveText('0')
  await tap(page, 3)
  await expect(result).toContainText('2回')
  expect(await totals(page)).toEqual({ count: 2, byVariant: { easy: 2 } })
})

test('プレイ中に問題選択へ戻っても途中経過が残り、選択画面にいた時間は数えない', async ({ page }) => {
  const button = (name: string | RegExp) => page.getByRole('button', { name })
  await button('ふつう').click()
  await expect(taps(page)).toHaveText('0')
  await tap(page, 2)
  await button('問題選択に戻る').click()
  await expect(button('やさしい')).toBeVisible()
  await expect(taps(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('テスト用ゲーム')
  const before = (await read<{ playMs: number }>(page, 'sessions')).playMs
  await page.waitForTimeout(1500)
  await button(/続きから.*ふつう/).click()
  await expect(taps(page)).toHaveText('2')
  await button('問題選択に戻る').click()
  await expect(button('やさしい')).toBeVisible()
  expect((await read<{ playMs: number }>(page, 'sessions')).playMs - before).toBeLessThan(1400)

  // 途中の問題があるので、別の難易度は確認してから始める
  await button('やさしい').click()
  await page.getByRole('dialog').getByRole('button', { name: '新しく始める' }).click()
  await expect(taps(page)).toHaveText('0')
  await button('問題選択に戻る').click()
  await expect(button(/続きから.*やさしい/)).toBeVisible()
})

test('クリア後は3つの選択肢を示し、問題選択には「続きから」を出さない', async ({ page }) => {
  await page.getByRole('button', { name: 'やさしい' }).click()
  await tap(page, 3)
  const result = page.getByRole('region', { name: 'クリア' })
  await expect(result.locator('.stack > *')).toHaveText(['次の問題', '問題選択に戻る', 'ホームに戻る'])
  await expect(page.getByRole('button', { name: '問題選択に戻る' })).toHaveCount(1)
  await page.getByRole('button', { name: '問題選択に戻る' }).click()
  await expect(page.getByRole('button', { name: 'やさしい' })).toBeVisible()
  await expect(page.getByRole('button', { name: '続きから' })).toHaveCount(0)
  // 途中の問題はないので、確認なしで次を始められる
  await page.getByRole('button', { name: 'ふつう' }).click()
  await expect(taps(page)).toHaveText('0')
  await tap(page, 3)
  await expect(result).toContainText('1回')
  expect(await totals(page)).toEqual({ count: 2, byVariant: { easy: 1, normal: 1 } })
})

test('クリア後に再読み込みしても二重に数えない', async ({ page }) => {
  await page.getByRole('button', { name: 'やさしい' }).click()
  await tap(page, 3)
  await expect(page.getByRole('region', { name: 'クリア' })).toContainText('1回')
  await page.reload()
  await expect(page.getByRole('button', { name: 'やさしい' })).toBeVisible()
  await expect(page.getByRole('button', { name: '続きから' })).toHaveCount(0)
  expect(await totals(page)).toEqual({ count: 1, byVariant: { easy: 1 } })
})

test('途中の問題があるとき、新しく始める前に確認する', async ({ page }) => {
  await page.getByRole('button', { name: 'ふつう' }).click()
  await tap(page)
  await expect(taps(page)).toHaveText('1')
  await page.reload()
  await page.getByRole('button', { name: 'やさしい' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'やめる' }).click()
  await expect(page.getByRole('button', { name: /続きから.*ふつう/ })).toBeVisible()
  await page.getByRole('button', { name: 'やさしい' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '新しく始める' }).click()
  await expect(taps(page)).toHaveText('0')
})

test('リセットは確認のうえ、初期状態に戻す', async ({ page }) => {
  await page.getByRole('button', { name: 'ふつう' }).click()
  await tap(page, 2)
  await page.getByRole('button', { name: 'リセット' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'やめる' }).click()
  await expect(taps(page)).toHaveText('2')
  await page.getByRole('button', { name: 'リセット' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '最初に戻す' }).click()
  await expect(taps(page)).toHaveText('0')
  await page.reload()
  await page.getByRole('button', { name: /続きから/ }).click()
  await expect(taps(page)).toHaveText('0')
})

test('保存領域が使えなくても遊べ、保存できないことを知らせる', async ({ page }) => {
  await page.addInitScript(() => { IDBFactory.prototype.open = () => { throw new Error('使用不可') } })
  await page.reload()
  await page.getByRole('button', { name: 'やさしい' }).click()
  await expect(page.getByRole('alert')).toContainText('保存できません')
  await tap(page, 3)
  await expect(page.getByRole('region', { name: 'クリア' })).toBeVisible()
})

test('問題を作れなかったときは、もう一度試せる', async ({ page }) => {
  await page.getByRole('button', { name: '失敗' }).click()
  await expect(page.getByRole('alert')).toContainText('問題を作れませんでした')
  await page.getByRole('button', { name: 'やさしい' }).click()
  await expect(taps(page)).toHaveText('0')
})

test('ブラウザを終了しても、続きから再開できる', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', '永続プロファイルでの検証はChromiumで行う')
  const profile = info.outputPath('profile')
  for (const expected of ['1', '2']) {
    const context = await chromium.launchPersistentContext(profile)
    const page = context.pages()[0]
    await page.goto(HARNESS_URL)
    await page.getByRole('button', { name: expected === '1' ? 'ふつう' : /続きから/ }).click()
    await tap(page)
    await expect(taps(page)).toHaveText(expected)
    // 表示から保存完了までは数ミリ秒の差がある。保存後の終了で失われないことを確かめる。
    await expect.poll(() => savedState(page)).toBe(Number(expected))
    await context.close()
  }
})

test('クリアした瞬間に「次の問題」を押しても、クリアを記録する', async ({ page }) => {
  // 保存に時間がかかる端末を再現する。
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      const request = original.apply(this, args)
      for (let i = 0; i < 20; i++) this.get('delay')
      return request
    }
  })
  await page.reload()
  await page.getByRole('button', { name: 'やさしい' }).click()
  await expect(taps(page)).toHaveText('0')
  await page.evaluate(async () => {
    const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)
    const paint = () => new Promise((done) => setTimeout(done))
    for (let i = 0; i < 3; i++) { button('押す')!.click(); await paint() }
    button('次の問題')!.click()
  })
  await expect(taps(page)).toHaveText('0')
  expect(await totals(page)).toEqual({ count: 1, byVariant: { easy: 1 } })
})
