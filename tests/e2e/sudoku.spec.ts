// 公開版と同じアプリで数独を遊ぶ。正解は端末内に保存された問題から読み取る。
import { chromium, expect, test, type Page } from '@playwright/test'
import { completedDigits } from '../../src/games/sudoku/board.ts'
import type { SudokuState } from '../../src/games/sudoku/state.ts'
import { read, totals } from './harness.ts'

const KINDS = ['4×4', '6×6', '9×9'].flatMap((size) => ['やさしい', 'ふつう', 'むずかしい'].map((level) => `${size} ${level}`))

const open = (page: Page) => page.goto('./#/game/sudoku')
const cells = (page: Page) => page.getByRole('group', { name: '盤面' }).getByRole('button')
const cell = (page: Page, index: number) => cells(page).nth(index)
const digit = (page: Page, d: number) => page.getByRole('group', { name: '数字' }).getByRole('button', { name: String(d), exact: true })
const tool = (page: Page, name: string) => page.getByRole('group', { name: '操作' }).getByRole('button', { name })
const cleared = (page: Page) => page.getByRole('region', { name: 'クリア' })
const saved = async (page: Page) => (await read<{ state: SudokuState } | undefined>(page, 'sessions'))?.state

async function start(page: Page, kind: string) {
  await page.getByRole('button', { name: kind, exact: true }).click()
  await expect(cells(page).first()).toBeVisible()
  // 保存が終わるまでは前の問題が読めてしまうため、画面の盤面と一致するまで待つ。
  const shown = (await cells(page).allTextContents()).map(Number)
  await expect.poll(async () => (await saved(page))?.values).toEqual(shown)
  const state = (await saved(page))!
  const blanks = state.givens.flatMap((v, i) => (v ? [] : [i]))
  return { ...state, blanks }
}
async function put(page: Page, index: number, d: number) {
  await cell(page, index).click()
  await digit(page, d).click()
}
/** まだ全部は置かれておらず、入力できる数字 */
const usable = (state: SudokuState) => Array.from({ length: state.size }, (_, i) => i + 1)
  .filter((d) => !completedDigits(state.size, state.values).has(d))

for (const size of ['4', '6', '9']) test(`${size}×${size}の3つの難易度を解いてクリアでき、別々に数える`, async ({ page }) => {
  test.setTimeout(120_000)
  for (const kind of KINDS.filter((k) => k.startsWith(size))) {
    await open(page)
    const { solution, blanks } = await start(page, kind)
    await expect(cells(page)).toHaveCount(solution.length)
    for (const i of blanks) {
      await expect(cleared(page)).toHaveCount(0)
      await put(page, i, solution[i])
    }
    await expect(cleared(page)).toContainText(new RegExp(`累計クリア数\\(${kind}\\)\\s*1回`))
    await expect(cleared(page)).toContainText('プレイ時間')
    await page.getByRole('link', { name: 'ホームに戻る' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ひまつぶし')
  }
  expect(await totals(page)).toEqual({
    count: 3, byVariant: { [`${size}-easy`]: 1, [`${size}-normal`]: 1, [`${size}-hard`]: 1 },
  })
})

test('ヒントだけでもクリアでき、同じ1回として数え、続けて別の問題が出る', async ({ page }) => {
  await open(page)
  const { blanks, givens } = await start(page, '6×6 むずかしい')
  for (const i of blanks) {
    await cell(page, i).click()
    await tool(page, 'ヒント').click()
  }
  await expect(cleared(page)).toContainText(/累計クリア数.*1回/)
  await page.getByRole('button', { name: '次の問題' }).click()
  await expect(cleared(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('数独 6×6 むずかしい')
  await expect.poll(async () => (await saved(page))!.givens.join()).not.toBe(givens.join())
  expect(await totals(page)).toEqual({ count: 1, byVariant: { '6-hard': 1 } })
})

test('メモ・消去・元に戻すが使え、初期配置は変えられない', async ({ page }) => {
  await open(page)
  const state = await start(page, '9×9 ふつう')
  const { blanks: [a], givens } = state
  const [x, y, z] = usable(state)
  await cell(page, a).click()
  await tool(page, 'メモ').click()
  await expect(tool(page, 'メモ')).toHaveAttribute('aria-pressed', 'true')
  await digit(page, x).click()
  await digit(page, y).click()
  await expect(cell(page, a)).toHaveAccessibleName(new RegExp(`メモ ${x} ${y}$`))
  await digit(page, x).click()
  await expect(cell(page, a)).toHaveAccessibleName(new RegExp(`メモ ${y}$`))
  await tool(page, 'メモ').click()
  await digit(page, z).click()
  await expect(cell(page, a)).toHaveText(String(z))
  await tool(page, 'メモ').click()
  await digit(page, x).click()
  await expect(page.getByRole('status')).toContainText('メモは空欄に')
  await expect(cell(page, a)).toHaveText(String(z))
  await tool(page, 'メモ').click()
  await tool(page, '消す').click()
  await expect(cell(page, a)).toHaveAccessibleName(/空欄/)
  await tool(page, '元に戻す').click()
  await expect(cell(page, a)).toHaveText(String(z))
  await tool(page, '元に戻す').click()
  await expect(cell(page, a)).toHaveAccessibleName(new RegExp(`メモ ${y}$`))

  const given = givens.findIndex(Boolean)
  await put(page, given, usable(state).find((d) => d !== givens[given])!)
  await expect(cell(page, given)).toHaveText(String(givens[given]))
  await expect(page.getByRole('status')).toContainText('変えられません')
  await tool(page, '消す').click()
  await expect(cell(page, given)).toHaveText(String(givens[given]))
})

test('マスを選ばずに押したときは、選ぶよう案内する', async ({ page }) => {
  await open(page)
  const state = await start(page, '4×4 やさしい')
  await digit(page, usable(state)[0]).click()
  await expect(page.getByRole('status')).toContainText('マスを選んで')
  await tool(page, 'ヒント').click()
  await expect(page.getByRole('status')).toContainText('空欄を選んで')
})

test('選んだマスの行・列・ブロックと同じ数字を強調し、重複を色と文で知らせる', async ({ page }) => {
  await open(page)
  const state = await start(page, '9×9 やさしい')
  const { givens, blanks } = state
  const background = (i: number) => cell(page, i).evaluate((e) => getComputedStyle(e).backgroundColor)
  const near = (a: number, b: number) => Math.floor(a / 9) === Math.floor(b / 9) || a % 9 === b % 9
    || (Math.floor(a / 27) === Math.floor(b / 27) && Math.floor((a % 9) / 3) === Math.floor((b % 9) / 3))
  const picked = givens.findIndex((v, i) => v && givens.some((w, j) => w === v && !near(i, j)))
  await cell(page, picked).click()
  const others = givens.map((_, i) => i).filter((i) => i !== picked)
  const same = others.filter((i) => givens[i] === givens[picked])
  const peers = others.filter((i) => near(i, picked))
  const plain = others.filter((i) => !same.includes(i) && !peers.includes(i))
  const colors = async (list: number[]) => [...new Set(await Promise.all(list.map(background)))]
  const [sameColor, peerColor, plainColor] = [await colors(same), await colors(peers), await colors(plain)]
  for (const c of [sameColor, peerColor, plainColor]) expect(c).toHaveLength(1)
  expect(new Set([...sameColor, ...peerColor, ...plainColor, await background(picked)]).size).toBe(4)

  // 同じ行・列・ブロックにある数字を、わざと重ねる
  const [target, other] = blanks.flatMap((b) => givens.flatMap((v, i) => (usable(state).includes(v) && near(i, b) ? [[b, i]] : [])))[0]
  await put(page, target, givens[other])
  for (const i of [target, other]) await expect(cell(page, i)).toHaveAccessibleName(/重複/)
  await expect(page.getByRole('status')).toContainText('重なっています')
  expect([sameColor[0], peerColor[0], plainColor[0]]).not.toContain(await background(other))
  await tool(page, '元に戻す').click()
  await expect(cell(page, other)).not.toHaveAccessibleName(/重複/)
  await expect(page.getByRole('status')).toHaveText('')
})

test('間違えて全部埋めてもクリアにならず、重複を手がかりに直してクリアできる', async ({ page }) => {
  await open(page)
  const state = await start(page, '4×4 ふつう')
  const [first, ...rest] = state.blanks
  await put(page, first, usable(state).find((d) => d !== state.solution[first])!)
  for (const i of rest) await put(page, i, state.solution[i])
  await expect(cell(page, first)).toHaveAccessibleName(/重複/)
  await expect(cleared(page)).toHaveCount(0)
  // 数字が入ったマスのヒントは、消してからと案内する
  await cell(page, first).click()
  await tool(page, 'ヒント').click()
  await expect(page.getByRole('status')).toContainText('空欄を選んで')
  await tool(page, '消す').click()
  await tool(page, 'ヒント').click()
  await expect(cleared(page)).toContainText('1回')
})

test('数字・メモ・ヒント・取り消しの履歴が、別画面への移動と再読み込みの後も残る', async ({ page }) => {
  await open(page)
  const state = await start(page, '9×9 むずかしい')
  const [a, b, c] = state.blanks
  const memo = usable(state).find((d) => d !== state.solution[a] && d !== state.solution[b])!
  await put(page, a, state.solution[a])
  await cell(page, b).click()
  await tool(page, 'ヒント').click()
  await tool(page, 'メモ').click()
  await put(page, c, memo)
  const check = async () => {
    await page.getByRole('button', { name: /続きから.*9×9 むずかしい/ }).click()
    await expect(cell(page, a)).toHaveText(String(state.solution[a]))
    await expect(cell(page, b)).toHaveAccessibleName(new RegExp(`${state.solution[b]} ヒント`))
    await expect(cell(page, c)).toHaveAccessibleName(new RegExp(`メモ ${memo}$`))
  }
  await page.getByRole('link', { name: 'ホームへ戻る' }).click()
  await page.getByRole('link', { name: 'クイズ' }).click()
  await page.getByRole('link', { name: 'ホームへ戻る' }).click()
  await page.getByRole('link', { name: '数独' }).click()
  await check()
  await page.reload()
  await check()
  await page.getByRole('button', { name: '問題選択に戻る' }).click()
  await check()
  for (const i of [c, b, a]) {
    await tool(page, '元に戻す').click()
    await expect(cell(page, i)).toHaveAccessibleName(/空欄/)
  }
  await expect(tool(page, '元に戻す')).toBeDisabled()
})

for (const size of [4, 6, 9]) test(`${size}×${size}で、全部置いた数字のボタンだけが使えなくなり、減ると戻る`, async ({ page }) => {
  await open(page)
  const state = await start(page, `${size}×${size} むずかしい`)
  const { solution, givens } = state
  const d = usable(state)[0]
  const targets = state.blanks.filter((i) => solution[i] === d)
  const last = targets.at(-1)!
  const spare = state.blanks.find((i) => solution[i] !== d)!
  const opacity = () => digit(page, d).evaluate((e) => Number(getComputedStyle(e).opacity))
  for (const i of targets) {
    await expect(digit(page, d)).toBeEnabled()
    expect(await opacity()).toBe(1)
    await put(page, i, d)
  }
  await expect(digit(page, d)).toBeDisabled()
  expect(await opacity()).toBeLessThan(0.5)

  // 押しても、キーボードでも、メモでも入らない
  await cell(page, spare).click()
  await digit(page, d).click({ force: true })
  await expect(page.getByRole('status')).toContainText('すべて置かれています')
  await page.keyboard.press(String(d))
  await tool(page, 'メモ').click()
  await digit(page, d).click({ force: true })
  await tool(page, 'メモ').click()
  await expect(cell(page, spare)).toHaveAccessibleName(/空欄$/)

  // 再開しても使えないまま
  await page.getByRole('button', { name: '問題選択に戻る' }).click()
  await page.getByRole('button', { name: /続きから/ }).click()
  await expect(digit(page, d)).toBeDisabled()

  // 取り消し・消去・上書き・リセットで減ると、また使える
  await tool(page, '元に戻す').click()
  await expect(digit(page, d)).toBeEnabled()
  await put(page, last, d)
  await expect(digit(page, d)).toBeDisabled()
  await tool(page, '消す').click()
  await expect(digit(page, d)).toBeEnabled()
  // ヒントで最後の1つが入ったときも使えなくなる
  await tool(page, 'ヒント').click()
  await expect(digit(page, d)).toBeDisabled()
  await page.getByRole('button', { name: 'リセット' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '最初に戻す' }).click()
  await expect(digit(page, d)).toBeEnabled()

  // 個数がそろっても、重複しているうちは使える
  const near = (i: number) => givens.some((v, j) => v === d && Math.floor(i / size) === Math.floor(j / size))
  const clash = state.blanks.find((i) => solution[i] !== d && near(i))
  if (clash !== undefined) {
    for (const i of [clash, ...targets.slice(1)]) await put(page, i, d)
    await expect(cell(page, clash)).toHaveAccessibleName(/重複/)
    await expect(digit(page, d)).toBeEnabled()
  }
})

test('問題選択に戻って別の盤面を選べ、クリア後は「続きから」が出ない', async ({ page }) => {
  await open(page)
  await start(page, '9×9 やさしい')
  await page.getByRole('button', { name: '問題選択に戻る' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('数独')
  await expect(page.getByRole('button', { name: /続きから.*9×9 やさしい/ })).toBeVisible()
  await page.getByRole('button', { name: '4×4 やさしい' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '新しく始める' }).click()
  await expect(cells(page)).toHaveCount(16)
  await expect.poll(async () => (await saved(page))?.size).toBe(4)
  const { solution, givens } = (await saved(page))!
  for (const [i, v] of givens.entries()) if (!v) await put(page, i, solution[i])
  await expect(cleared(page).locator('.stack > *')).toHaveText(['次の問題', '問題選択に戻る', 'ホームに戻る'])
  await page.getByRole('button', { name: '問題選択に戻る' }).click()
  await expect(page.getByRole('button', { name: '6×6 ふつう' })).toBeVisible()
  await expect(page.getByRole('button', { name: /続きから/ })).toHaveCount(0)
  expect(await totals(page)).toEqual({ count: 1, byVariant: { '4-easy': 1 } })
})

test('9×9のやさしいは、最初から50〜55個の数字が入っている', async ({ page }) => {
  await open(page)
  const { givens } = await start(page, '9×9 やさしい')
  expect(givens.filter(Boolean).length).toBeGreaterThanOrEqual(50)
  expect(givens.filter(Boolean).length).toBeLessThanOrEqual(55)
})

test('リセットすると、同じ問題の最初の状態に戻る', async ({ page }) => {
  await open(page)
  const state = await start(page, '6×6 ふつう')
  const { blanks: [a, b], givens } = state
  await put(page, a, usable(state)[0])
  await cell(page, b).click()
  await tool(page, 'ヒント').click()
  await page.getByRole('button', { name: 'リセット' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '最初に戻す' }).click()
  for (const i of [a, b]) await expect(cell(page, i)).toHaveAccessibleName(/空欄/)
  await expect.poll(async () => (await saved(page))!.values).toEqual(givens)
})

test('小さな画面でも横にはみ出さず、クリア後すぐに3つの選択肢が見える', async ({ page }) => {
  for (const [width, height] of [[320, 568], [375, 667]]) {
    await page.setViewportSize({ width, height })
    await open(page)
    await page.reload()
    await expect(page.getByRole('button', { name: '9×9 やさしい' })).toBeVisible()
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const heights = () => page.locator('a, button:not([data-cell])').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))
    await fits()
    expect(Math.min(...await heights())).toBeGreaterThanOrEqual(48)
    const { solution, blanks } = await start(page, '9×9 やさしい')
    await fits()
    expect(Math.min(...await heights())).toBeGreaterThanOrEqual(48)
    const box = (await cell(page, 0).boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(32)
    for (const i of blanks) await put(page, i, solution[i])
    for (const choice of await cleared(page).locator('button, a').all()) await expect(choice).toBeInViewport({ ratio: 1 })
  }
})

test('キーボードでも、移動・入力・消去ができる', async ({ page, isMobile }) => {
  test.skip(isMobile, 'PC向けの操作')
  await open(page)
  const state = await start(page, '4×4 むずかしい')
  const target = state.blanks.find((i) => i % 4 > 0)!
  await cell(page, target - 1).click()
  await page.keyboard.press('ArrowRight')
  const d = usable(state)[0]
  await page.keyboard.press(String(d))
  await expect(cell(page, target)).toHaveText(String(d))
  await expect(cell(page, target)).toBeFocused()
  await page.keyboard.press('Backspace')
  await expect(cell(page, target)).toHaveAccessibleName(/空欄/)
  await page.keyboard.press('9') // この盤面にない数字
  await expect(cell(page, target)).toHaveAccessibleName(/空欄/)
})

test('通信を切って再起動しても、新しい問題を作り、中断した問題を再開できる', async ({ browserName, baseURL }, info) => {
  test.skip(browserName !== 'chromium', '永続プロファイルでの検証はChromiumで行う')
  test.setTimeout(90_000) // ブラウザを何度も起動し、公開URLからの読み込みも待つ
  const profile = info.outputPath('profile')
  const online = await chromium.launchPersistentContext(profile, { baseURL })
  const first = online.pages()[0]
  await first.goto('./')
  await expect(first.getByTestId('offline-status')).toHaveText('オフラインで起動できます', { timeout: 30_000 })
  await online.close()

  const offline = await chromium.launchPersistentContext(profile, { baseURL, offline: true })
  const page = offline.pages()[0]
  await open(page)
  const { blanks: [a], solution } = await start(page, '9×9 むずかしい')
  await cell(page, a).click()
  await tool(page, 'ヒント').click()
  await expect.poll(async () => (await saved(page))!.values[a]).toBe(solution[a])
  await offline.close()

  const again = await chromium.launchPersistentContext(profile, { baseURL, offline: true })
  const reopened = again.pages()[0]
  await open(reopened)
  await reopened.getByRole('button', { name: /続きから/ }).click()
  await expect(cell(reopened, a)).toHaveText(String(solution[a]))
  await again.close()
})
