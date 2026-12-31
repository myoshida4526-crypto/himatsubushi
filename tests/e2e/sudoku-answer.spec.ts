// 数独の「正解を見る」。公開版と同じアプリで確かめる。
import { expect, test, type Page } from '@playwright/test'
import type { SudokuState } from '../../src/games/sudoku/state.ts'
import type { Session } from '../../src/storage/store.ts'
import { read } from './harness.ts'

const WARNING = '正解を表示すると、この問題はクリア扱いになりません。'
const LEVELS = ['やさしい', 'ふつう', 'むずかしい']
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const cells = (page: Page) => page.getByRole('group', { name: '盤面', exact: true }).getByRole('button')
const answers = (page: Page) => page.getByRole('group', { name: '正解の盤面' }).locator('[data-cell]')
const ended = (page: Page) => page.getByRole('region', { name: '正解の表示' })
const cleared = (page: Page) => page.getByRole('region', { name: 'クリア' })
const dialog = (page: Page) => page.getByRole('dialog')
const saved = (page: Page) => read<Session<SudokuState> | undefined>(page, 'sessions')
const record = (page: Page) => read<{ count: number; byVariant: object; playMs: number }>(page, 'records')
const put = async (page: Page, index: number, digit: number) => {
  await cells(page).nth(index).click()
  await page.getByRole('group', { name: '数字', exact: true }).getByRole('button', { name: String(digit), exact: true }).click()
}

async function start(page: Page, kind: string) {
  // アプリが保存先を用意し終えてから読む
  await expect(button(page, kind)).toBeVisible()
  const before = (await saved(page))?.puzzleId
  await button(page, kind).click()
  await expect(cells(page).first()).toBeVisible()
  await expect.poll(async () => (await saved(page))?.puzzleId).not.toBe(before)
  const { state } = (await saved(page))!
  return { ...state, blanks: state.givens.flatMap((v, i) => (v ? [] : [i])) }
}
async function reveal(page: Page) {
  await button(page, '正解を見る').click()
  await expect(dialog(page)).toContainText(WARNING)
  await dialog(page).getByRole('button', { name: '正解を表示する' }).click()
  await expect(ended(page)).toBeVisible()
}
/** 間違いを1つ、自力の正解を1つ、ヒントを1つ入れる。残りは空欄 */
async function playSome(page: Page, { blanks, solution, size }: Awaited<ReturnType<typeof start>>) {
  const [own, hinted, ...rest] = blanks
  await put(page, own, solution[own])
  await cells(page).nth(hinted).click()
  await button(page, 'ヒント').click()
  // 置き終えた数字のボタンは使えないため、使える数字で間違える
  for (const digit of Array.from({ length: size }, (_, i) => i + 1)) {
    const wrong = rest.find((i) => solution[i] !== digit)!
    await cells(page).nth(wrong).click()
    const key = page.getByRole('group', { name: '数字', exact: true }).getByRole('button', { name: String(digit), exact: true })
    if (await key.getAttribute('aria-disabled') === 'true') continue
    await key.click()
    return { own, hinted, wrong, digit, filled: rest.find((i) => i !== wrong)! }
  }
  throw new Error('間違いを入れられません')
}

for (const size of [4, 6, 9]) test(`${size}×${size}の3つの難易度とも、正解を表示でき、クリアに数えない`, async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('./#/game/sudoku')
  for (const level of LEVELS) {
    const kind = `${size}×${size} ${level}`
    const state = await start(page, kind)
    const { own, hinted, wrong, digit, filled } = await playSome(page, state)
    const given = state.givens.findIndex(Boolean)

    // やめると、そのまま続けられる
    await button(page, '正解を見る').click()
    await expect(dialog(page)).toContainText(WARNING)
    await dialog(page).getByRole('button', { name: 'やめる' }).click()
    await expect(answers(page)).toHaveCount(0)
    await expect(cells(page).nth(wrong)).toHaveText(String(digit))

    await reveal(page)
    const shown = await answers(page).evaluateAll((all) => all.map((e) => Number(e.firstChild!.textContent)))
    expect(shown).toEqual(state.solution)
    for (const [index, origin, text] of [
      [given, 'given', /最初からある数字$/], [own, 'own', /自分で正しく入れた数字$/], [hinted, 'hinted', /ヒントで入れた数字$/],
      [filled, 'filled', /正解表示で補った数字$/], [wrong, 'corrected', new RegExp(`正解表示で直した数字\\(入れた数字は${digit}\\)$`)],
    ] as const) {
      await expect(answers(page).nth(index)).toHaveAttribute('data-origin', origin)
      await expect(answers(page).nth(index)).toHaveAccessibleName(text)
    }
    await expect(page.getByRole('list', { name: '数字の見分け方' }).getByRole('listitem')).toHaveCount(5)

    // 終わった問題は、編集も再開もできず、クリアにもならない
    await expect(ended(page)).toContainText('この問題はクリアに数えません')
    await expect(ended(page)).not.toContainText('累計クリア数')
    await expect(cleared(page)).toHaveCount(0)
    for (const name of ['数字', '操作']) await expect(page.getByRole('group', { name, exact: true })).toHaveCount(0)
    for (const name of ['リセット', '正解を見る']) await expect(button(page, name)).toHaveCount(0)
    await page.keyboard.press('1')
    await expect.poll(async () => (await saved(page))!.revealed).toBe(true)
    await button(page, '問題選択に戻る').click()
    await expect(button(page, kind)).toBeVisible()
    await expect(button(page, /続きから/)).toHaveCount(0)
  }
  expect(await record(page)).toMatchObject({ count: 0, byVariant: {} })
  expect((await record(page)).playMs).toBeGreaterThan(0)
  await page.goto('./#/medals')
  expect(await read(page, 'records', 'medals') ?? {}).toEqual({})
})

test('正解を表示した後に再読み込みしても数えず、次の問題は普通に解いて数えられる', async ({ page }) => {
  await page.goto('./#/game/sudoku')
  await start(page, '4×4 やさしい')
  await reveal(page)
  await page.reload() // 保存が終わる前に閉じても、控えから取り込む
  await expect(button(page, '4×4 やさしい')).toBeVisible()
  await expect(button(page, /続きから/)).toHaveCount(0)
  expect(await saved(page)).toMatchObject({ cleared: true, revealed: true })
  expect(await record(page)).toMatchObject({ count: 0, byVariant: {} })

  await start(page, '4×4 やさしい')
  await reveal(page)
  const before = (await saved(page))!.puzzleId
  await button(page, '次の問題').click()
  await expect(cells(page)).toHaveCount(16)
  await expect.poll(async () => (await saved(page))!.puzzleId).not.toBe(before)
  const { givens, solution } = (await saved(page))!.state
  for (const [i, v] of givens.entries()) if (!v) await put(page, i, solution[i])
  await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
  expect(await record(page)).toMatchObject({ count: 1, byVariant: { '4-easy': 1 } })
})

test('正解の表示を保存できないまま閉じても、次に開いたときクリアに数えない', async ({ page }) => {
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (sessionStorage.getItem('broken')) throw new DOMException('容量不足', 'QuotaExceededError')
      return original.apply(this, args)
    }
  })
  await page.goto('./#/game/sudoku')
  await start(page, '4×4 ふつう')
  await page.evaluate(() => sessionStorage.setItem('broken', '1'))
  await reveal(page)
  await expect(ended(page).getByRole('alert')).toContainText('正解を表示したことを記録できませんでした')
  await button(page, '次の問題').click()
  await expect(dialog(page)).toContainText('正解を表示したことを、まだ記録できていません')
  await dialog(page).getByRole('button', { name: 'やめる' }).click()
  await page.evaluate(() => sessionStorage.removeItem('broken'))
  await page.reload()
  await expect(button(page, '4×4 ふつう')).toBeVisible()
  await expect(button(page, /続きから/)).toHaveCount(0)
  expect(await saved(page)).toMatchObject({ cleared: true, revealed: true })
  expect(await record(page)).toMatchObject({ count: 0 })
})

test('2つの画面で同じ問題を開き、片方で正解を表示したら、もう片方で解いても数えない', async ({ page, context }) => {
  await page.goto('./#/game/sudoku')
  const { blanks, solution } = await start(page, '4×4 やさしい')
  const other = await context.newPage()
  await other.goto('./#/game/sudoku')
  await button(other, /続きから/).click()
  await expect(cells(other)).toHaveCount(16)
  await page.bringToFront()
  await reveal(page)
  await expect.poll(async () => (await saved(page))!.revealed).toBe(true)
  await other.bringToFront()
  for (const i of blanks) await put(other, i, solution[i])
  await expect(ended(other)).toContainText('この問題はクリアに数えません')
  expect(await record(page)).toMatchObject({ count: 0 })
})

for (const theme of ['light', 'dark'] as const) test(`${theme === 'light' ? 'ライト' : 'ダーク'}モードで、どの数字も読みやすく、小さな画面でもはみ出さない`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('./')
  await page.evaluate((t) => localStorage.setItem('himatsubushi:settings', JSON.stringify({ sound: false, theme: t })), theme)
  await page.goto('./#/game/sudoku')
  await page.reload()
  const state = await start(page, '9×9 むずかしい')
  const fits = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    const heights = await page.locator('a, button:not([data-cell])').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height))
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(48)
  }
  await fits()
  await playSome(page, state)
  await reveal(page)
  await fits()
  await expect(answers(page).first()).toBeInViewport({ ratio: 1 })
  const looks = await answers(page).evaluateAll((all) => {
    const light = (color: string) => {
      const [r, g, b] = color.match(/[\d.]+/g)!.map((v) => Number(v) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    return all.map((e) => {
      const { color, backgroundColor, fontWeight } = getComputedStyle(e)
      const [a, b] = [light(color), light(backgroundColor)].sort((x, y) => y - x)
      return { origin: (e as HTMLElement).dataset.origin!, contrast: (a + 0.05) / (b + 0.05), shape: `${fontWeight}${e.querySelector('small')?.textContent ?? ''}` }
    })
  })
  for (const { contrast } of looks) expect(contrast).toBeGreaterThanOrEqual(4.5)
  // 凡例の見た目は、盤面のマスと同じ
  const paint = (e: Element) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor, s.fontWeight].join() }
  for (const origin of ['given', 'own', 'hinted', 'filled', 'corrected']) {
    expect(await page.locator(`.legend .${origin}`).evaluate(paint)).toBe(await page.locator(`.answer .${origin}`).first().evaluate(paint))
  }
  // 色を見なくても、太さと印だけで5種類を見分けられる
  const shapes = new Map(looks.map(({ origin, shape }) => [origin, shape]))
  expect(shapes.size).toBe(5)
  expect(new Set(shapes.values()).size).toBe(5)
})
