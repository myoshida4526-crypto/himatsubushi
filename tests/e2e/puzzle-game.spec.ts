// 全パズル共通の流れを、3回押すとクリアになるテスト用ゲームで確かめる。
import { chromium, expect, test, type Page } from '@playwright/test'

const URL = 'http://localhost:4174/'
test.skip(!!process.env.E2E_BASE_URL, 'テスト用ゲームは公開版に含まれない')

const tap = (page: Page, times = 1) => page.getByRole('button', { name: '押す' }).click({ clickCount: times })
const taps = (page: Page) => page.getByTestId('taps')
const read = <T>(page: Page, name: 'records' | 'sessions') => page.evaluate(async (name) => {
  const db = await new Promise<IDBDatabase>((ok, ng) => {
    const r = indexedDB.open('himatsubushi'); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error)
  })
  const value = await new Promise<unknown>((ok) => {
    const r = db.transaction(name).objectStore(name).get('sudoku'); r.onsuccess = () => ok(r.result)
  })
  db.close()
  return value
}, name) as Promise<T>
const totals = async (page: Page) => {
  const { count, byVariant } = await read<{ count: number; byVariant: Record<string, number> }>(page, 'records')
  return { count, byVariant }
}
const savedState = async (page: Page) => (await read<{ state: number }>(page, 'sessions')).state

test.beforeEach(async ({ page }) => { await page.goto(URL) })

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
    await page.goto(URL)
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
