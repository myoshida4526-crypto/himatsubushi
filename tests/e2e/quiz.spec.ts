// 公開版と同じアプリでクイズを遊ぶ。正解は、収録元の問題ファイルから調べる。
import { chromium, expect, test, type Page } from '@playwright/test'
import { loadBank } from '../../scripts/quiz-bank-plugin.ts'
import type { QuizState } from '../../src/games/quiz/engine.ts'
import type { GameRecord } from '../../src/storage/store.ts'
import { GENRES } from '../../src/quiz/validate.ts'
import { read } from './harness.ts'

const bank = loadBank()
const open = (page: Page) => page.goto('./#/game/quiz')
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const choices = (page: Page) => page.getByRole('group', { name: '選択肢' }).getByRole('button')
const choice = (page: Page, text: string) => choices(page).filter({ has: page.getByText(text, { exact: true }) })
const question = (page: Page) => page.locator('[data-question]')
const result = (page: Page) => page.getByRole('region', { name: 'クリア' })
const explained = (page: Page) => page.locator('.quiz-result')
const forward = (page: Page) => button(page, /^(次へ|結果を見る)$/)
const saved = (page: Page) => read<{ state: QuizState; puzzleId: string } | undefined>(page, 'sessions', 'quiz')
const record = (page: Page) => read<GameRecord>(page, 'records', 'quiz')
const answersSaved = (page: Page, count: number) =>
  expect.poll(async () => (await saved(page))?.state.answers.length).toBe(count)

async function start(page: Page, genre: string, course: string) {
  await button(page, genre).click()
  await expect(button(page, genre)).toHaveAttribute('aria-pressed', 'true')
  await button(page, course).click()
  await expect(question(page)).toBeVisible()
}
async function current(page: Page) {
  const id = await question(page).getAttribute('data-question')
  return bank.questions.find((q) => q.id === id)!
}
type Way = 'correct' | 'wrong' | 'skip'
async function reply(page: Page, way: Way) {
  const q = await current(page)
  if (way === 'skip') await button(page, 'スキップして正解を見る').click()
  else await choice(page, way === 'correct' ? q.answer : q.choices.find((c) => c !== q.answer)!).click()
  await expect(explained(page)).toContainText(q.answer)
  await expect(explained(page)).toContainText(q.explanation)
  return q
}
async function advance(page: Page) {
  await page.waitForTimeout(360) // 連打よけの時間
  await forward(page).click()
}

test('10問コースは、回答後に正解と解説を示し、10問で終わって成績を記録する', async ({ page }) => {
  await open(page)
  await start(page, '食べ物', '10問')
  const ways: Way[] = ['correct', 'wrong', 'skip', 'correct', 'correct', 'wrong', 'correct', 'skip', 'correct', 'correct']
  const asked = new Set<string>()
  for (const [i, way] of ways.entries()) {
    await expect(page.locator('.quiz-progress')).toContainText(`${i + 1} / 10問`)
    const q = await reply(page, way)
    expect(q.genre).toBe('food')
    asked.add(q.id)
    await expect(explained(page).getByRole('heading')).toHaveText({ correct: '正解!', wrong: '残念!', skip: 'スキップしました' }[way])
    await expect(choice(page, q.answer).getByRole('img', { name: '正解' })).toBeVisible()
    await expect(page.getByRole('img', { name: 'あなたの答え' })).toHaveCount(way === 'wrong' ? 1 : 0)
    await expect(forward(page)).toHaveText(i === 9 ? '結果を見る' : '次へ')
    await advance(page)
  }
  expect(asked.size).toBe(10)
  await expect(result(page)).toContainText(/正解数\s*6問/)
  await expect(result(page)).toContainText(/回答数\s*8問/)
  await expect(result(page)).toContainText(/正解率\s*75%/)
  await expect(result(page)).toContainText(/スキップ\s*2問/)
  await expect(result(page)).toContainText(/累計正解数\s*6問/)
  await expect(result(page).locator('.stack > *')).toHaveText(['同じコースをもう一度', 'ジャンル選択に戻る', 'ホームに戻る'])
  const totals = await record(page)
  expect(totals).toMatchObject({ count: 6, byVariant: { food: 6 }, quiz: { answered: { food: 8 } } })
  expect(Object.keys(totals.quiz!.history).sort()).toEqual([...asked].sort())
  const { puzzleId } = (await saved(page))!
  await button(page, '同じコースをもう一度').click()
  await expect(page.locator('.quiz-progress')).toContainText('1 / 10問')
  await expect.poll(async () => (await saved(page))!.puzzleId).not.toBe(puzzleId)
})

test('20問コースは20問で終わり、混合では複数のジャンルから出る', async ({ page }) => {
  test.setTimeout(60_000)
  await open(page)
  await start(page, 'ジャンル混合', '20問')
  const genres = new Set<string>()
  const ids = new Set<string>()
  for (let i = 0; i < 20; i++) {
    const q = await reply(page, 'correct')
    genres.add(q.genre); ids.add(q.id)
    await expect(page.locator('.quiz-question .small')).toHaveText(GENRES.find((g) => g.id === q.genre)!.name)
    await advance(page)
  }
  await expect(result(page)).toContainText(/正解数\s*20問/)
  expect(ids.size).toBe(20)
  expect(genres.size).toBeGreaterThan(3)
  const totals = await record(page)
  expect(totals.count).toBe(20)
  expect(Object.values(totals.byVariant).reduce((a, b) => a + b, 0)).toBe(20)
})

test('エンドレスは終了を押すまで続き、間違えても終わらず、答えていない問題は数えない', async ({ page }) => {
  await open(page)
  await start(page, '難読漢字', 'エンドレス')
  for (let i = 0; i < 12; i++) {
    await expect(page.locator('.quiz-progress')).toContainText(`${i + 1}問目`)
    await reply(page, i < 11 ? 'wrong' : 'correct')
    await advance(page)
  }
  await button(page, '終了して結果を見る').click()
  await expect(result(page)).toContainText(/正解数\s*1問/)
  await expect(result(page)).toContainText(/回答数\s*12問/)
  expect(await record(page)).toMatchObject({ count: 1, quiz: { answered: { kanji: 12 } } })
})

for (const { id, name } of GENRES) {
  test(`${name}を選ぶと、そのジャンルだけが出る`, async ({ page }) => {
    await open(page)
    await start(page, name, 'エンドレス')
    for (let i = 0; i < 4; i++) {
      expect((await reply(page, 'skip')).genre).toBe(id)
      await advance(page)
    }
  })
}

test('出題済みの問題を避け、残りを先に出す', async ({ page }) => {
  await open(page)
  await expect(button(page, '10問')).toBeVisible()
  const ids = bank.questions.filter((q) => q.genre === 'science').map((q) => q.id)
  const left = ids.slice(-3)
  // 残り3問になるまで出題済みにしておく
  await page.evaluate(async (seen) => {
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('himatsubushi'); r.onsuccess = () => ok(r.result) })
    const tx = db.transaction('records', 'readwrite')
    const history = Object.fromEntries(seen.map((id) => [id, { shown: 1, last: 'correct', at: 1 }]))
    tx.objectStore('records').put({ count: 0, byVariant: {}, playMs: 0, quiz: { answered: {}, history } }, 'quiz')
    await new Promise((ok) => { tx.oncomplete = ok })
    db.close()
  }, ids.slice(0, -3))
  await start(page, '科学・自然', '10問')
  const asked: string[] = []
  for (let i = 0; i < 4; i++) { asked.push((await reply(page, 'correct')).id); await advance(page) }
  expect(asked.slice(0, 3).sort()).toEqual([...left].sort())
  expect(left).not.toContain(asked[3])
})

test('連打しても1問に1回だけ数え、解説を飛ばさない', async ({ page }) => {
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(e.message))
  await open(page)
  await start(page, 'スポーツ', 'エンドレス')
  for (let i = 0; i < 5; i++) {
    const before = await question(page).getAttribute('data-question')
    await page.evaluate(() => {
      const press = (selector: string) => document.querySelectorAll<HTMLElement>(selector).forEach((e) => e.click())
      for (let n = 0; n < 5; n++) press('.quiz-choices button, .quiz > button:not(:last-child)')
    })
    await expect(explained(page)).toBeVisible()
    await page.evaluate(() => document.querySelectorAll<HTMLElement>('.quiz > .primary').forEach((e) => e.click()))
    expect(await question(page).getAttribute('data-question')).toBe(before)
    await answersSaved(page, i + 1)
    await advance(page)
    await expect(explained(page)).toHaveCount(0)
  }
  const { quiz, count } = await record(page)
  expect(Object.values(quiz!.history).reduce((sum, h) => sum + h.shown, 0)).toBe(5)
  expect(count).toBeLessThanOrEqual(5)
  expect(failures).toEqual([])
})

test('答えた直後・途中で閉じても同じ所から続き、正解を二重に数えず、ほかのゲームと混ざらない', async ({ page }) => {
  await open(page)
  await start(page, '日本史', '10問')
  await reply(page, 'correct')
  await advance(page)
  const q = await reply(page, 'correct')
  await answersSaved(page, 2)
  const order = await choices(page).locator('span').allTextContents()
  const check = async () => {
    await button(page, '続きから(日本史 10問)').click()
    await expect(page.locator('.quiz-progress')).toContainText('2 / 10問')
    await expect(question(page)).toHaveText(q.question)
    expect(await choices(page).locator('span').allTextContents()).toEqual(order)
    await expect(explained(page)).toContainText('正解!')
    await choices(page).first().click({ force: true })
    expect(await record(page)).toMatchObject({ count: 2, quiz: { answered: { 'japanese-history': 2 } } })
  }
  await page.reload()
  await check()
  await button(page, 'ジャンル選択に戻る').click()
  await check()
  await page.getByRole('link', { name: 'ホームへ戻る' }).click()
  await page.getByRole('link', { name: '数独' }).click()
  await button(page, '4×4 やさしい').click()
  await expect(page.locator('[data-cell]')).toHaveCount(16)
  await page.goto('./#/game/quiz')
  await check()
  await advance(page)
  // 答える前の問題も、選択肢の並びのまま続く
  await expect(page.locator('.quiz-progress')).toContainText('3 / 10問')
  await expect.poll(async () => (await saved(page))!.state.at).toBe(2)
  const third = await question(page).textContent()
  const thirdOrder = await choices(page).locator('span').allTextContents()
  await page.reload()
  await button(page, '続きから(日本史 10問)').click()
  await expect(question(page)).toHaveText(third!)
  expect(await choices(page).locator('span').allTextContents()).toEqual(thirdOrder)
  await expect(explained(page)).toHaveCount(0)
  await page.goto('./#/game/sudoku')
  await expect(button(page, /続きから.*4×4 やさしい/)).toBeVisible()
})

test('途中のクイズをやめて新しく始めても、それまでの成績は残る。終えると「続きから」は出ない', async ({ page }) => {
  await open(page)
  await start(page, '世界史', '10問')
  await reply(page, 'correct')
  await button(page, 'ジャンル選択に戻る').click()
  await button(page, 'エンドレス').click()
  await expect(page.getByRole('dialog')).toContainText('世界史 10問')
  await expect(page.getByRole('dialog')).toContainText('ここまでの成績は残ります')
  await page.getByRole('dialog').getByRole('button', { name: '新しく始める' }).click()
  await expect(page.locator('.quiz-progress')).toContainText('1問目')
  await reply(page, 'correct')
  await button(page, '終了して結果を見る').click()
  await expect(result(page)).toContainText(/累計正解数\s*2問/)
  await button(page, 'ジャンル選択に戻る').click()
  await expect(button(page, /続きから/)).toHaveCount(0)
  await page.reload()
  await expect(button(page, '10問')).toBeVisible()
  await expect(button(page, /続きから/)).toHaveCount(0)
  expect((await record(page)).count).toBe(2)
})

test('保存できない間の成績は、確認なしに捨てず、回復後に1回だけ記録する', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (sessionStorage.getItem('broken')) throw new DOMException('容量不足', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await open(page)
  await start(page, '一般雑学', '10問')
  await answersSaved(page, 0)
  await page.evaluate(() => sessionStorage.setItem('broken', '1'))
  await reply(page, 'correct')
  await expect(page.getByRole('alert')).toContainText('記録を保存できませんでした')
  await button(page, 'ジャンル選択に戻る').click()
  await button(page, '20問').click()
  await expect(page.getByRole('dialog')).toContainText('成績をまだ記録できていません')
  await page.getByRole('dialog').getByRole('button', { name: 'やめる' }).click()
  // 保存できないままアプリを閉じても、次に開いて回復していれば記録される
  await page.reload()
  await button(page, '20問').click()
  await expect(page.getByRole('dialog')).toContainText('成績をまだ記録できていません')
  await page.getByRole('dialog').getByRole('button', { name: 'やめる' }).click()
  await page.evaluate(() => sessionStorage.removeItem('broken'))
  await page.reload()
  await button(page, '続きから(一般雑学 10問)').click()
  await expect(explained(page)).toContainText('正解!')
  expect((await record(page)).count).toBe(1)
})

test('プレイ記録に累計とジャンル別成績を示し、出題履歴で問題と正解を確かめられる', async ({ page }) => {
  await open(page)
  await start(page, '日本地理', 'エンドレス')
  const asked = []
  for (const way of ['correct', 'wrong', 'skip', 'correct'] as Way[]) { asked.push(await reply(page, way)); await advance(page) }
  await answersSaved(page, 4)
  await page.goto('./#/records')
  const card = page.getByRole('region', { name: 'クイズ' })
  await expect(card).toContainText(/累計正解数\s*2問/)
  await expect(card).toContainText(/累計回答数\s*3問/)
  await expect(card).toContainText(/正解率\s*67%/)
  await card.getByRole('link', { name: 'ジャンル別成績・出題履歴' }).click()
  const all = bank.questions.filter((q) => q.genre === 'japanese-geography').length
  await expect(page.getByRole('row', { name: /日本地理/ })).toHaveText(new RegExp(`2/3\\s*67%\\s*4/${all}`))
  await expect(page.getByRole('row')).toHaveCount(11)
  const items = page.getByRole('region', { name: '出題履歴' }).getByRole('listitem')
  await expect(items).toHaveCount(4)
  for (const [i, mark] of ['正解', 'スキップ', '不正解', '正解'].entries()) {
    const q = asked[3 - i]
    await expect(items.nth(i)).toContainText(mark)
    await expect(items.nth(i)).toContainText(q.question)
    await expect(items.nth(i)).toContainText(q.answer)
  }
  await page.getByRole('link', { name: '記録へ戻る' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('プレイ記録')
})

test('小さな画面でも横にはみ出さず、答えるとすぐに解説と「次へ」が見える', async ({ page }) => {
  test.setTimeout(60_000)
  for (const [width, height] of [[320, 568], [375, 667], [412, 839]]) {
    await page.setViewportSize({ width, height })
    await open(page)
    await page.reload()
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await expect(button(page, 'ジャンル混合')).toBeVisible()
    await fits()
    await button(page, 'ジャンル混合').click()
    await button(page, 'エンドレス').click()
    if (width > 320) await page.getByRole('dialog').getByRole('button', { name: '新しく始める' }).click()
    await expect(page.locator('.quiz-progress')).toContainText('1問目')
    for (let i = 0; i < 6; i++) {
      await expect(question(page)).toBeInViewport({ ratio: 1 })
      await fits()
      const heights = await page.locator('a, button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(48)
      await reply(page, i % 2 ? 'wrong' : 'correct')
      await expect(forward(page)).toBeInViewport({ ratio: 1 })
      await expect(explained(page)).toBeInViewport({ ratio: 1 })
      await fits()
      await advance(page)
    }
  }
  await page.goto('./#/records/quiz')
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(page.getByRole('listitem').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('キーボードだけでも、答えて次へ進める', async ({ page, isMobile }) => {
  test.skip(isMobile, 'PC向けの操作')
  await open(page)
  await start(page, '昭和・平成', '10問')
  const first = await question(page).textContent()
  await choices(page).nth(1).focus()
  await page.keyboard.press('Enter')
  await expect(explained(page)).toBeVisible()
  await page.waitForTimeout(360)
  for (let n = 0; n < 8 && !(await forward(page).evaluate((e) => e === document.activeElement)); n++) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(question(page)).not.toHaveText(first!)
})

test('通信を切って再起動しても、出題と再開ができる', async ({ browserName, baseURL }, info) => {
  test.skip(browserName !== 'chromium', '永続プロファイルでの検証はChromiumで行う')
  const profile = info.outputPath('profile')
  const online = await chromium.launchPersistentContext(profile, { baseURL })
  await online.pages()[0].goto('./')
  await expect(online.pages()[0].getByTestId('offline-status')).toHaveText('オフラインで起動できます', { timeout: 30_000 })
  await online.close()

  const offline = await chromium.launchPersistentContext(profile, { baseURL, offline: true })
  const page = offline.pages()[0]
  await open(page)
  await start(page, '世界地理', '10問')
  await reply(page, 'correct')
  await answersSaved(page, 1)
  await offline.close()

  const again = await chromium.launchPersistentContext(profile, { baseURL, offline: true })
  await open(again.pages()[0])
  await button(again.pages()[0], '続きから(世界地理 10問)').click()
  await expect(explained(again.pages()[0])).toContainText('正解!')
  await again.close()
})
