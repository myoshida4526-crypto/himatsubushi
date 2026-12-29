// クリアの保存に失敗したときの流れを、テスト用ゲームで確かめる。
import { expect, test, type Page } from '@playwright/test'
import { HARNESS_URL, savedState, tap, taps, totals } from './harness.ts'

test.skip(!!process.env.E2E_BASE_URL, 'テスト用ゲームは公開版に含まれない')

/** 保存先の故障を再現する。再読み込み後も続く */
const setBroken = (page: Page, broken: boolean) =>
  page.evaluate((v) => sessionStorage.setItem('broken', v), broken ? '1' : '')

const result = (page: Page) => page.getByRole('region', { name: 'クリア' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (sessionStorage.getItem('broken')) throw new DOMException('容量不足', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.goto(HARNESS_URL)
  await button(page, 'やさしい').click()
  await tap(page, 2)
  await setBroken(page, true)
  await tap(page)
  await expect(result(page).getByRole('alert')).toContainText('クリアを記録できませんでした')
})

test('失敗中は次の問題へ進まずクリア状態を保ち、再試行で1回だけ記録する', async ({ page }) => {
  await expect(result(page)).not.toContainText('累計クリア数')
  await button(page, '次の問題').click()
  await expect(page.getByRole('dialog')).toContainText('記録できていません')
  await page.getByRole('dialog').getByRole('button', { name: 'やめる' }).click()
  await expect(taps(page)).toHaveText('3')
  await button(page, 'もう一度保存する').click()
  await expect(button(page, 'もう一度保存する')).toBeEnabled()
  await expect(result(page).getByRole('alert')).toBeVisible()

  await setBroken(page, false)
  await button(page, 'もう一度保存する').click()
  await expect(result(page)).toContainText(/累計クリア数.*1回/)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await button(page, '次の問題').click()
  await expect(taps(page)).toHaveText('0')
  expect(await totals(page)).toEqual({ count: 1, byVariant: { easy: 1 } })
})

test('保存先が回復していれば「次の問題」で記録してから進む', async ({ page }) => {
  await setBroken(page, false)
  await button(page, '次の問題').click()
  await expect(taps(page)).toHaveText('0')
  expect(await totals(page)).toEqual({ count: 1, byVariant: { easy: 1 } })
})

test('了承すれば記録を残さず続けられ、回復後の問題は記録される', async ({ page }) => {
  await button(page, '次の問題').click()
  await button(page, '記録せずに進む').click()
  await expect(taps(page)).toHaveText('0')
  await expect(page.getByRole('alert')).toContainText('保存できません')
  await setBroken(page, false)
  // 保存が回復すると注意書きが消えてボタンの位置がずれるため、消えてから続ける
  await tap(page)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await tap(page, 2)
  await expect(result(page)).toContainText(/累計クリア数.*1回/)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(await totals(page)).toEqual({ count: 1, byVariant: { easy: 1 } })
})

test('失敗したまま再読み込みしても、開き直したとき1回だけ記録する', async ({ page }) => {
  await setBroken(page, false)
  await page.reload()
  await expect(button(page, 'やさしい')).toBeVisible()
  expect(await totals(page)).toEqual({ count: 1, byVariant: { easy: 1 } })
  await page.reload()
  await expect(button(page, 'やさしい')).toBeVisible()
  expect(await totals(page)).toEqual({ count: 1, byVariant: { easy: 1 } })
})

test('開き直しても失敗が続くときは、了承なしに前のクリアを捨てない', async ({ page }) => {
  await page.reload()
  await button(page, 'ふつう').click()
  await expect(page.getByRole('dialog')).toContainText('記録できていません')
  await page.getByRole('dialog').getByRole('button', { name: 'やめる' }).click()
  await setBroken(page, false)
  await button(page, 'ふつう').click()
  await expect(taps(page)).toHaveText('0')
  expect(await totals(page)).toEqual({ count: 1, byVariant: { easy: 1 } })
})

test('失敗中に問題選択へ戻っても前のクリアを失わず、回復後に1回だけ記録する', async ({ page }) => {
  await button(page, '問題選択に戻る').click()
  await expect(button(page, 'ふつう')).toBeVisible()
  await expect(page.getByRole('button', { name: '続きから' })).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('保存できません')
  await button(page, 'ふつう').click()
  await expect(page.getByRole('dialog')).toContainText('記録できていません')
  await page.getByRole('dialog').getByRole('button', { name: 'やめる' }).click()
  await setBroken(page, false)
  await button(page, 'ふつう').click()
  await expect(taps(page)).toHaveText('0')
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(await totals(page)).toEqual({ count: 1, byVariant: { easy: 1 } })
})

for (const [name, stashBroken] of [['', false], ['控えも残せないとき、', true]] as const) {
  test(`${name}保存できないまま問題選択へ戻っても、途中の問題を続けられる`, async ({ page }) => {
    await button(page, '次の問題').click()
    await button(page, '記録せずに進む').click()
    await expect(taps(page)).toHaveText('0')
    if (stashBroken) await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('使用不可') } })
    await tap(page, 2)
    await button(page, '問題選択に戻る').click()
    await page.getByRole('button', { name: /続きから.*やさしい/ }).click()
    await expect(taps(page)).toHaveText('2')
    // 途中の問題を捨てて始めた後、捨てた問題が戻ってこない
    await button(page, '問題選択に戻る').click()
    await button(page, 'ふつう').click()
    await expect(page.getByRole('dialog')).toContainText('途中の問題(やさしい)')
    await page.getByRole('dialog').getByRole('button', { name: '新しく始める' }).click()
    await expect(taps(page)).toHaveText('0')
    await page.evaluate(() => sessionStorage.removeItem('broken'))
    await tap(page)
    await expect(page.getByRole('alert')).toHaveCount(0)
    // 控えが使えないため、保存が終わる前に閉じると最後の操作は残らない
    await expect.poll(() => savedState(page)).toBe(1)
    await page.reload()
    await page.getByRole('button', { name: /続きから.*ふつう/ }).click()
    await expect(taps(page)).toHaveText('1')
  })
}
