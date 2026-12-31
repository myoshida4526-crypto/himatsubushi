// 最終総合検証で加えた確認。複数の機能を組み合わせた動作と、時間のかかる全数の確認を行う。
// 全2,000問の出題と連続プレイは、環境変数 FINAL_CHECK=1 を付けたときだけ実行する。
import { chromium, expect, test, type Page } from '@playwright/test'
import { readFile, readdir } from 'node:fs/promises'
import { loadBank } from '../../scripts/quiz-bank-plugin.ts'
import type { QuizState } from '../../src/games/quiz/engine.ts'
import type { SudokuState } from '../../src/games/sudoku/state.ts'
import { GENRES } from '../../src/quiz/validate.ts'
import type { GameRecord, Session } from '../../src/storage/store.ts'
import { read } from './harness.ts'

const bank = loadBank()
const full = !!process.env.FINAL_CHECK
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const record = (page: Page, game: string) => read<GameRecord>(page, 'records', game)
const session = <S>(page: Page, game: string) => read<Session<S> | undefined>(page, 'sessions', game)
const forward = (page: Page) => page.locator('.quiz > .primary')
const width = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth)

/** 今の問題に答えて次へ進む。選んだ答えを返す */
async function reply(page: Page, right: boolean) {
  const id = await page.locator('[data-question]').getAttribute('data-question')
  const q = bank.questions.find((b) => b.id === id)!
  const picked = right ? q.answer : q.choices.find((c) => c !== q.answer)!
  await page.locator('.quiz-choices button').filter({ has: page.getByText(picked, { exact: true }) }).click()
  await expect(page.locator('.quiz-result h2')).toHaveText(right ? '正解!' : '残念!')
  return { q, picked }
}
async function advance(page: Page) {
  await page.waitForTimeout(360) // 連打よけの時間
  await forward(page).click()
}
async function startSudoku(page: Page, kind: string) {
  await page.goto('./#/game/sudoku')
  await button(page, kind).click()
  await expect(page.locator('[data-cell]').first()).toBeVisible()
  await expect.poll(async () => (await session(page, 'sudoku'))?.cleared).toBe(false)
}
async function reveal(page: Page) {
  await button(page, '正解を見る').click()
  await button(page, '正解を表示する').click()
  await expect(region(page, '正解の表示')).toBeVisible()
}

test('通信を切って再起動しても、4ゲーム・クイズの振り返り・数独の正解表示・記録・メダル・設定を使える', async ({ browserName, baseURL, isMobile, viewport, userAgent }, info) => {
  test.skip(browserName !== 'chromium', '永続プロファイルでの検証はChromiumで行う')
  test.setTimeout(90_000)
  const options = { baseURL, isMobile, viewport, userAgent }
  const profile = info.outputPath('profile')
  const online = await chromium.launchPersistentContext(profile, options)
  await online.pages()[0].goto('./')
  await expect(online.pages()[0].getByTestId('offline-status')).toHaveText('オフラインで起動できます', { timeout: 30_000 })
  await online.close()

  const offline = await chromium.launchPersistentContext(profile, { ...options, offline: true })
  const page = offline.pages()[0]
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(e.message))
  await page.goto('./#/game/quiz')
  await button(page, '10問').click()
  for (let i = 0; i < 10; i++) { await reply(page, i % 2 === 0); await advance(page) }
  await button(page, '間違えた問題を見返す').click()
  await expect(region(page, '間違えた問題').getByRole('listitem')).toHaveCount(5)
  await startSudoku(page, '9×9 むずかしい')
  await reveal(page)
  await expect(page.locator('.answer [data-cell]')).toHaveCount(81)
  for (const game of ['parking', 'water-sort']) {
    await page.goto(`./#/game/${game}`)
    await button(page, 'むずかしい').click()
    await expect(button(page, 'ヒント')).toBeVisible({ timeout: 20_000 })
    await button(page, 'ヒント').click()
  }
  await page.goto('./#/records')
  await expect(region(page, 'クイズ')).toContainText(/累計正解数\s*5問/)
  await expect(region(page, '数独')).toContainText(/累計クリア数\s*0回/)
  await page.goto('./#/medals')
  await expect(region(page, 'クイズのメダル')).toContainText('1 / 11枚')
  await page.goto('./#/settings')
  await page.getByText('ダーク', { exact: true }).click()
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  expect(failures).toEqual([])
  await offline.close()
})

test('正解を表示した数独と途中のクイズを、別の端末へ移してもクリアにならず、移した先で間違いを見返せる', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker })
  await page.goto('./#/game/quiz')
  await button(page, '10問').click()
  const missed: string[] = []
  for (let i = 0; i < 4; i++) {
    const { q } = await reply(page, i % 2 === 0)
    if (i % 2) missed.push(q.question)
    await advance(page)
  }
  await expect.poll(async () => (await session<QuizState>(page, 'quiz'))!.state.at).toBe(4)
  await startSudoku(page, '6×6 ふつう')
  await reveal(page)
  await expect.poll(async () => (await session(page, 'sudoku'))!.revealed).toBe(true)
  await page.goto('./#/settings')
  // iPhone相当では共有画面になることがあるため、ダウンロードに統一する
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }) })
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'バックアップを保存').click()])
  const file = await readFile(await download.path())

  const other = await (await browser.newContext({ baseURL })).newPage()
  await other.goto('./#/settings')
  await other.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: file })
  await other.getByRole('dialog').getByRole('button', { name: '復元する' }).click()
  await expect(other.getByText('復元しました。')).toBeVisible()
  for (const game of ['sudoku', 'quiz']) {
    expect(await record(other, game)).toEqual(await record(page, game))
    expect(await session(other, game)).toEqual(await session(page, game))
  }
  await other.goto('./#/game/sudoku')
  await expect(button(other, '6×6 ふつう')).toBeVisible()
  await expect(button(other, /続きから/)).toHaveCount(0)
  expect(await record(other, 'sudoku')).toMatchObject({ count: 0, byVariant: {} })
  await other.goto('./#/game/quiz')
  await button(other, /続きから/).click()
  for (let i = 0; i < 6; i++) { await reply(other, true); await advance(other) }
  await button(other, '間違えた問題を見返す').click()
  await expect(other.locator('.quiz-review-question')).toHaveText(missed)
  await other.context().close()
})

test('公開に必要なファイルが、すべてオフライン用の保存対象に入っている', async ({ request }) => {
  test.skip(!!process.env.E2E_BASE_URL, '手元のビルド結果と比べる')
  const worker = await (await request.get('./sw.js')).text()
  const files = (await readdir('dist', { recursive: true, withFileTypes: true })).filter((e) => e.isFile())
    .map((e) => `${e.parentPath}/${e.name}`.replaceAll('\\', '/').replace(/^dist\//, ''))
    .filter((name) => name !== 'sw.js' && !name.startsWith('workbox-'))
  expect(files.length).toBeGreaterThan(10)
  expect(files.filter((name) => !worker.includes(`"${name}"`))).toEqual([])
})

for (const { id, name } of GENRES) test(`全数:${name}の200問が、幅320pxで1回ずつ正しく出題・判定・解説され、間違えた100問を見返せる`, async ({ page }, info) => {
  test.skip(!full || info.project.name !== 'pc', 'FINAL_CHECK=1 のとき、1つの環境で行う')
  test.setTimeout(400_000)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('./#/game/quiz')
  await button(page, name).click()
  await button(page, 'エンドレス').click()
  const seen = new Set<string>()
  const wrong: string[][] = []
  for (let i = 0; i < 200; i++) {
    const shown = page.locator('.quiz-choices button > span')
    const { q, picked } = await reply(page, i % 2 === 0)
    expect(q.genre).toBe(id)
    seen.add(q.id)
    await expect(page.locator('[data-question]')).toHaveText(q.question)
    expect((await shown.allTextContents()).sort()).toEqual([...q.choices].sort())
    await expect(page.locator('.quiz-result')).toContainText(`正解は「${q.answer}」`)
    await expect(page.locator('.quiz-result')).toContainText(q.explanation)
    expect(await width(page), q.id).toBeLessThanOrEqual(320)
    if (i % 2) wrong.push([q.question, picked, q.answer])
    if (i < 199) await advance(page)
  }
  expect(seen.size).toBe(200)
  await button(page, '終了して結果を見る').click()
  await expect(region(page, 'クリア')).toContainText(/正解数\s*100問/)
  await button(page, '間違えた問題を見返す').click()
  const listed = await page.locator('.quiz-review li').evaluateAll((all) =>
    all.map((e) => ['.quiz-review-question', '.miss dd', '.right dd'].map((s) => e.querySelector(s)!.textContent)))
  expect(listed).toEqual(wrong)
  expect(await width(page)).toBeLessThanOrEqual(320)
  expect(await record(page, 'quiz')).toMatchObject({ count: 100, byVariant: { [id]: 100 }, quiz: { answered: { [id]: 200 } } })
  await page.goto('./#/records/quiz')
  await expect(page.getByRole('row', { name: new RegExp(`^${name}`) })).toContainText('200/200')
})

test('連続プレイ:数独とクイズを切り替えながら約1分間遊んでも、記録が合い、エラーもメモリーの増え続けもない', async ({ page }, info) => {
  test.skip(!full || info.project.name !== 'pc', 'FINAL_CHECK=1 のとき、1つの環境で行う')
  test.setTimeout(150_000)
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(e.message))
  const cdp = await page.context().newCDPSession(page)
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6
  }
  let [cleared, revealed, correct] = [0, 0, 0]
  const heaps: number[] = []
  for (const end = Date.now() + 60_000; Date.now() < end;) {
    await page.goto('./#/game/sudoku')
    const last = (await session(page, 'sudoku').catch(() => undefined))?.puzzleId
    await button(page, '4×4 ふつう').click()
    await expect.poll(async () => (await session(page, 'sudoku'))?.puzzleId).not.toBe(last)
    if (cleared > revealed * 2) { await reveal(page); revealed++ } else {
      const { givens, solution } = (await session<SudokuState>(page, 'sudoku'))!.state
      for (const [i, v] of givens.entries()) if (!v) { await page.locator('[data-cell]').nth(i).click(); await page.keyboard.press(String(solution[i])) }
      await expect(region(page, 'クリア')).toContainText('累計クリア数')
      cleared++
    }
    await page.goto('./#/game/quiz')
    await button(page, '10問').click()
    for (let i = 0; i < 10; i++) { await reply(page, i % 3 > 0); correct += i % 3 > 0 ? 1 : 0; await advance(page) }
    await button(page, '間違えた問題を見返す').click()
    await button(page, '結果に戻る').first().click()
    await expect(region(page, 'クリア')).toContainText(new RegExp(`累計正解数\\s*${correct}問`))
    heaps.push(await heap())
  }
  expect((await record(page, 'sudoku')).count).toBe(cleared)
  expect((await record(page, 'quiz')).count).toBe(correct)
  expect(revealed).toBeGreaterThan(0)
  expect(failures).toEqual([])
  console.log(`クリア${cleared} 正解表示${revealed} 正解${correct} メモリー(MB) ${heaps.map((h) => h.toFixed(1)).join(' ')}`)
  expect(heaps.at(-1)!).toBeLessThan(heaps[0] + 10)
})
