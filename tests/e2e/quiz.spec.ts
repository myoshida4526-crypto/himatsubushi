// 公開版と同じアプリでクイズを遊ぶ。正解は、収録元の問題ファイルから調べる。
import { chromium, expect, test, type Page } from '@playwright/test'
import { loadBank } from '../../scripts/quiz-bank-plugin.ts'
import type { QuizState } from '../../src/games/quiz/engine.ts'
import type { GameRecord } from '../../src/storage/store.ts'
import { GOALS } from '../../src/medals/medals.ts'
import { GENRES, isSample } from '../../src/quiz/validate.ts'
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
const sum = (values: Record<string, number>) => Object.values(values).reduce((a, b) => a + b, 0)
/** 正式な問題と見本問題の成績を合わせたもの。見本が正式な問題に入れ替わっても、同じテストを使えるようにする */
async function scores(page: Page) {
  const { byVariant, count, quiz } = await record(page)
  const { answered, history, samples } = quiz!
  expect(count).toBe(sum(byVariant))
  // 見本問題は、必ず別枠に入っている
  for (const id of Object.keys(history)) expect(isSample(id) && !(id in samples.history)).toBe(false)
  const add = (a: Record<string, number>, b: Record<string, number>) =>
    Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, (a[k] ?? 0) + (b[k] ?? 0)]))
  return { correct: add(byVariant, samples.correct), answered: add(answered, samples.answered), history: { ...history, ...samples.history } }
}
/** 結果画面の累計は、正式な問題の正解だけを数える */
const expectTotal = async (page: Page, correct: number) => {
  const { count, quiz } = await record(page)
  expect(count + sum(quiz!.samples.correct)).toBe(correct)
  await expect(result(page)).toContainText(new RegExp(`累計正解数(\\(見本を除く\\))?\\s*${count}問`))
}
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
/** 指定した問題を、出題済みにしておく */
async function markShown(page: Page, ids: string[]) {
  await page.evaluate(async (seen) => {
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('himatsubushi'); r.onsuccess = () => ok(r.result) })
    const tx = db.transaction('records', 'readwrite')
    const history = Object.fromEntries(seen.map((id) => [id, { shown: 1, last: 'correct', at: 1 }]))
    const samples = { correct: {}, answered: {}, history, playMs: 0 }
    tx.objectStore('records').put({ count: 0, byVariant: {}, playMs: 0, quiz: { answered: {}, history, samples } }, 'quiz')
    await new Promise((ok) => { tx.oncomplete = ok })
    db.close()
  }, ids)
}
const review = (page: Page) => page.getByRole('region', { name: '間違えた問題' })
const REVIEW = '間違えた問題を見返す'
/** 振り返りの1問ずつの内容が、間違えた順に合っているか */
async function expectReview(page: Page, wrong: { number: number; id: string; picked: string }[]) {
  const items = review(page).getByRole('listitem')
  await expect(items).toHaveCount(wrong.length)
  for (const [i, { number, id, picked }] of wrong.entries()) {
    const q = bank.questions.find((b) => b.id === id)!
    await expect(items.nth(i)).toContainText(`${number}問目 ・ ${GENRES.find((g) => g.id === q.genre)!.name}`)
    await expect(items.nth(i)).toContainText(q.question)
    await expect(items.nth(i).locator('.miss dd')).toHaveText(picked)
    await expect(items.nth(i).locator('.right dd')).toHaveText(q.answer)
    await expect(items.nth(i)).toContainText(q.explanation)
  }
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
  await expectTotal(page, 6)
  await expect(result(page).locator('.stack > *')).toHaveText([REVIEW, '同じコースをもう一度', 'ジャンル選択に戻る', 'ホームに戻る'])
  const totals = await scores(page)
  expect(totals).toMatchObject({ correct: { food: 6 }, answered: { food: 8 } })
  expect(Object.keys(totals.history).sort()).toEqual([...asked].sort())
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
  // 全問正解なら、振り返りのボタンは出ない
  await expect(button(page, REVIEW)).toHaveCount(0)
  // 収録済みのジャンルほど多く出るため、ジャンルの数までは決まらない
  expect(genres.size).toBeGreaterThan(1)
  expect(sum((await scores(page)).correct)).toBe(20)
})

test('間違えた問題だけを出題順に見返せて、結果に戻れ、成績もメダルも変わらない', async ({ page }) => {
  await open(page)
  await start(page, 'ジャンル混合', '10問')
  const ways: Way[] = ['wrong', 'correct', 'skip', 'wrong', 'correct', 'correct', 'correct', 'skip', 'correct', 'wrong']
  const wrong: { number: number; id: string; picked: string }[] = []
  for (const [i, way] of ways.entries()) {
    const { id } = await reply(page, way)
    if (way === 'wrong') {
      await answersSaved(page, i + 1)
      wrong.push({ number: i + 1, id, picked: (await saved(page))!.state.answers[i].picked! })
    }
    await advance(page)
  }
  await expectTotal(page, 5)
  const everything = async () => JSON.stringify([
    await record(page), await saved(page), await read(page, 'records', 'medals'), await page.evaluate(() => ({ ...localStorage })),
  ])
  const before = await everything()
  const shown = await result(page).textContent()
  for (let n = 0; n < 2; n++) {
    await button(page, REVIEW).click()
    await expect(result(page)).toHaveCount(0)
    await expect(review(page).getByRole('heading')).toHaveText('間違えた問題(3問)')
    await expect(review(page).getByRole('heading')).toBeInViewport()
    await expectReview(page, wrong)
    await (n ? button(page, '結果に戻る').last() : button(page, '結果に戻る').first()).click()
    await expect(review(page)).toHaveCount(0)
    await expect(result(page)).toHaveText(shown!)
  }
  expect(await everything()).toBe(before)
  // 次のクイズには、前のクイズの間違いを持ち越さない
  await button(page, '同じコースをもう一度').click()
  await expect(page.locator('.quiz-progress')).toContainText('1 / 10問')
  for (let i = 0; i < 10; i++) { await reply(page, i ? 'correct' : 'skip'); await advance(page) }
  await expect(result(page)).toContainText(/正解数\s*9問/)
  await expect(button(page, REVIEW)).toHaveCount(0)
})

test('小さな画面の振り返りでも、最も長い選択肢が折り返され、横にはみ出さない', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await open(page)
  await expect(button(page, '10問')).toBeVisible()
  // 間違いの選択肢が長い6問だけを未出題にして、必ず出す
  const longest = (q: (typeof bank.questions)[number]) => q.choices.filter((c) => c !== q.answer).sort((a, b) => b.length - a.length)[0]
  const top = [...bank.questions].sort((a, b) => longest(b).length - longest(a).length).slice(0, 6)
  await markShown(page, bank.questions.filter((q) => !top.includes(q)).map(({ id }) => id))
  await start(page, 'ジャンル混合', 'エンドレス')
  for (let i = 0; i < 6; i++) {
    const q = await current(page)
    expect(top).toContain(q)
    await choice(page, longest(q)).click()
    await advance(page)
  }
  await button(page, '終了して結果を見る').click()
  for (const item of await result(page).locator('button, a').all()) await expect(item).toBeInViewport({ ratio: 1 })
  await button(page, REVIEW).click()
  await expect(review(page).getByRole('listitem')).toHaveCount(6)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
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
  expect(await scores(page)).toMatchObject({ correct: { kanji: 1 }, answered: { kanji: 12 } })
})

for (const { id, name } of GENRES) {
  test(`${name}を選ぶと、そのジャンルだけが出る`, async ({ page }) => {
    await open(page)
    await start(page, name, 'エンドレス')
    for (let i = 0; i < 4; i++) {
      expect((await reply(page, 'skip')).genre).toBe(id)
      await advance(page)
    }
    const missed = await reply(page, 'wrong')
    await answersSaved(page, 5)
    const { picked } = (await saved(page))!.state.answers[4]
    await button(page, '終了して結果を見る').click()
    await button(page, REVIEW).click()
    await expectReview(page, [{ number: 5, id: missed.id, picked: picked! }])
  })
}

test('出題済みの問題を避け、残りを先に出す', async ({ page }) => {
  await open(page)
  await expect(button(page, '10問')).toBeVisible()
  const ids = bank.questions.filter((q) => q.genre === 'science').map((q) => q.id)
  const left = ids.slice(-3)
  // 残り3問になるまで出題済みにしておく
  await markShown(page, ids.slice(0, -3))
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
    const first = await choices(page).first().locator('span').textContent()
    await page.evaluate(() => {
      const press = (selector: string) => document.querySelectorAll<HTMLElement>(selector).forEach((e) => e.click())
      for (let n = 0; n < 5; n++) press('.quiz-choices button, .quiz > button:not(:last-child)')
    })
    await expect(explained(page)).toBeVisible()
    await page.evaluate(() => document.querySelectorAll<HTMLElement>('.quiz > .primary').forEach((e) => e.click()))
    expect(await question(page).getAttribute('data-question')).toBe(before)
    await answersSaved(page, i + 1)
    // 最初に押した答えが残り、後の連打にすり替わらない
    expect((await saved(page))!.state.answers[i].picked).toBe(first)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await advance(page)
    await expect(explained(page)).toHaveCount(0)
  }
  const { history, correct } = await scores(page)
  expect(Object.values(history).reduce((total, h) => total + h.shown, 0)).toBe(5)
  expect(sum(correct)).toBeLessThanOrEqual(5)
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
    expect(await scores(page)).toMatchObject({ correct: { 'japanese-history': 2 }, answered: { 'japanese-history': 2 } })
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
  await expectTotal(page, 2)
  await button(page, 'ジャンル選択に戻る').click()
  await expect(button(page, /続きから/)).toHaveCount(0)
  await page.reload()
  await expect(button(page, '10問')).toBeVisible()
  await expect(button(page, /続きから/)).toHaveCount(0)
  expect(sum((await scores(page)).correct)).toBe(2)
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
  expect(sum((await scores(page)).correct)).toBe(1)
})

test('プレイ記録に累計とジャンル別成績を示し、出題履歴で問題と正解を確かめられる', async ({ page }) => {
  await open(page)
  await start(page, '日本地理', 'エンドレス')
  const asked = []
  for (const way of ['correct', 'wrong', 'skip', 'correct'] as Way[]) { asked.push(await reply(page, way)); await advance(page) }
  await answersSaved(page, 4)
  await page.goto('./#/records')
  const card = page.getByRole('region', { name: 'クイズ' })
  const official = !bank.sampleGenres.includes('japanese-geography')
  await expect(card).toContainText(official ? /累計正解数\s*2問/ : /累計正解数\s*0問/)
  await expect(card).toContainText(official ? /累計回答数\s*3問/ : /累計回答数\s*0問/)
  await expect(card.getByText('見本問題の成績は含みません')).toHaveCount(official ? 0 : 1)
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
  // 数字の桁が増えても、文字の幅が広い書体の端末でも、成績表がカードからはみ出さない
  for (const font of ['', 'Verdana, "DejaVu Sans"']) expect(await page.locator('.quiz-table').evaluate((table: HTMLElement, font) => {
    table.style.fontFamily = font
    table.querySelectorAll('tbody tr').forEach((tr) => ['1234/1500', '100%', '200/200'].forEach((t, i) => { tr.querySelectorAll('td')[i].textContent = t }))
    const card = table.closest('.card')!
    return table.getBoundingClientRect().right <= card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight) + 1
  }, font)).toBe(true)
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
  test.setTimeout(90_000) // ブラウザを何度も起動し、公開URLからの読み込みも待つ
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

test('2つの画面で同じ問題に違う答えをしても、保存内容と累計が一致し、記録された続きから再開できる', async ({ page, context }) => {
  await open(page)
  await start(page, '科学・自然', '10問')
  await answersSaved(page, 0)
  const other = await context.newPage()
  await open(other)
  await button(other, '続きから(科学・自然 10問)').click()
  await expect(question(other)).toHaveText((await question(page).textContent())!)
  const q = await reply(page, 'wrong')
  await answersSaved(page, 1)
  await reply(other, 'correct')
  await expect(other.getByRole('alert')).toContainText('記録されません')
  const { state } = (await saved(page))!
  expect(state.answers.map((x) => x.outcome)).toEqual(['wrong'])
  await other.goto('./#/records/quiz')
  await expect(other.getByRole('row', { name: /科学・自然/ })).toContainText('0/1')
  await open(other)
  await button(other, '続きから(科学・自然 10問)').click()
  await expect(explained(other).getByRole('heading')).toHaveText('残念!')
  await expect(question(other)).toHaveText(q.question)
  await advance(other)
  await reply(other, 'correct')
  await answersSaved(other, 2)
  expect((await saved(page))!.state.answers.map((x) => x.outcome)).toEqual(['wrong', 'correct'])
  // 先へ進んだ画面を、古いほうの画面の操作で戻さない
  await advance(page)
  await expect(page.getByRole('alert')).toContainText('記録されません')
  await answersSaved(page, 2)
  expect((await saved(page))!.state.at).toBe(1)
})

test.describe('見本問題から正式な問題への入れ替え', () => {
  // 問題集の差し替えを再現するため、オフライン用の保存を使わない
  test.use({ serviceWorkers: 'block' })
  const official = (genre: string, count: number) => Array.from({ length: count }, (_, i) => ({
    id: `${genre}-${String(i + 1).padStart(4, '0')}`, genre, question: `正式な問題${i + 1}`,
    choices: ['正', '誤1', '誤2', '誤3'], answer: '正', explanation: '正式な解説',
  }))
  const samples = GENRES.flatMap(({ id }) => Array.from({ length: 10 }, (_, i) => ({ ...official(id, 10)[i], id: `${id}-${9001 + i}`, question: `見本${i + 1}` })))
  const serve = (page: Page, released: string[]) => page.route('**/_virtual_quiz-bank*', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `export default ${JSON.stringify({
      questions: [...released.flatMap((g) => official(g, 25)), ...samples.filter((q) => !released.includes(q.genre))],
      sampleGenres: GENRES.map(({ id }) => id).filter((id) => !released.includes(id)),
    })}`,
  }))
  const pick = async (page: Page, times: number) => {
    for (let i = 0; i < times; i++) {
      await choice(page, '正').click()
      await expect(explained(page)).toBeVisible()
      await advance(page)
    }
  }

  test('1ジャンルずつ収録しても、見本の成績は混ざらずに消え、正式な成績とほかのゲームの記録は残る', async ({ page }) => {
    test.setTimeout(60_000)
    await serve(page, [])
    await page.goto('./#/game/sudoku')
    await button(page, '4×4 やさしい').click()
    await expect(page.locator('[data-cell]')).toHaveCount(16)
    await open(page)
    // 分ける前の版で、見本問題を3問答えて2問正解していた端末
    await expect(button(page, '10問')).toBeVisible()
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('himatsubushi'); r.onsuccess = () => ok(r.result) })
      const tx = db.transaction('records', 'readwrite')
      const one = (last: string) => ({ shown: 1, last, at: 1 })
      tx.objectStore('records').put({
        count: 2, byVariant: { food: 1, kanji: 1 }, playMs: 60_000,
        quiz: { answered: { food: 2, kanji: 1 }, history: { 'food-9001': one('correct'), 'food-9002': one('wrong'), 'kanji-9001': one('correct') } },
      }, 'quiz')
      tx.objectStore('records').put({ count: 7, byVariant: { '4x4-easy': 7 }, playMs: 1234 }, 'sudoku')
      await new Promise((ok) => { tx.oncomplete = ok })
      db.close()
    })
    const row = (name: string) => page.getByRole('row', { name: new RegExp(`^${name}`) })
    await page.goto('./#/records')
    const card = page.getByRole('region', { name: 'クイズ' })
    await expect(card).toContainText(/累計正解数\s*0問/)
    await expect(card).toContainText(/累計プレイ時間\s*0秒/)
    await page.goto('./#/records/quiz')
    await expect(row('食べ物')).toContainText(/見本.*1\/2\s*50%\s*2\/10/)

    // 食べ物だけを正式な問題にする
    await page.unroute('**/_virtual_quiz-bank*')
    await serve(page, ['food'])
    await page.reload()
    await expect(row('食べ物')).toHaveText(/^食べ物\s*0\/0\s*—\s*0\/25$/)
    await expect(row('難読漢字')).toContainText(/見本.*1\/1/)
    await open(page)
    await start(page, '食べ物', '10問')
    await pick(page, 10)
    await expect(result(page)).toContainText(/累計正解数\(見本を除く\)\s*10問/)
    await button(page, 'ジャンル選択に戻る').click()
    await start(page, '難読漢字', '10問')
    await pick(page, 10)
    await expect(result(page)).toContainText(/累計正解数\(見本を除く\)\s*10問/)

    // すべて正式な問題にする
    await page.unroute('**/_virtual_quiz-bank*')
    await serve(page, GENRES.map(({ id }) => id))
    await page.goto('./#/records')
    await page.reload()
    await expect(card).toContainText(/累計正解数\s*10問/)
    await expect(card).toContainText(/累計回答数\s*10問/)
    await expect(card).not.toContainText('見本')
    await page.goto('./#/records/quiz')
    await expect(row('食べ物')).toHaveText(/^食べ物\s*10\/10\s*100%\s*10\/25$/)
    await expect(row('難読漢字')).toHaveText(/^難読漢字\s*0\/0\s*—\s*0\/25$/)
    expect((await record(page)).quiz!.samples).toEqual({ correct: {}, answered: {}, history: {}, playMs: 0 })
    expect(await read(page, 'records', 'sudoku')).toEqual({ count: 7, byVariant: { '4x4-easy': 7 }, playMs: 1234 })
  })

  test('見本問題の途中で正式な問題に入れ替わっても、続きから遊べ、正式な問題の分だけを累計に加える', async ({ page }) => {
    await serve(page, [])
    await open(page)
    await start(page, 'スポーツ', '10問')
    await pick(page, 3)
    await answersSaved(page, 3)
    await page.unroute('**/_virtual_quiz-bank*')
    await serve(page, ['sports'])
    await page.reload()
    await button(page, '続きから(スポーツ 10問)').click()
    await expect(page.locator('.quiz-progress')).toContainText('4 / 10問')
    await expect(question(page)).toContainText('正式な問題')
    await pick(page, 7)
    await expect(result(page)).toContainText(/累計正解数\(見本を除く\)\s*7問/)
    expect(await record(page)).toMatchObject({ count: 7, byVariant: { sports: 7 }, quiz: { answered: { sports: 7 }, samples: { correct: {}, answered: {} } } })
  })
})

for (const { id, name } of GENRES.filter((g) => !bank.sampleGenres.includes(g.id))) {
  test(`正式な問題(${name})を続けて解くと、重複なく出題され、正解と解説が正しく示され、正式な成績だけに加わる`, async ({ page }) => {
    test.setTimeout(120_000)
    const count = Math.min(50, bank.questions.filter((q) => q.genre === id).length)
    await page.setViewportSize({ width: 320, height: 640 })
    await open(page)
    await start(page, name, 'エンドレス')
    const asked = new Set<string>()
    for (let n = 1; n <= count; n++) {
      const q = await reply(page, 'correct')
      expect(isSample(q.id)).toBe(false)
      asked.add(q.id)
      await expect(explained(page)).toContainText('正解!')
      await expect(choices(page)).toHaveCount(4)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), q.id).toBe(true)
      if (n < count) await advance(page)
    }
    expect(asked.size).toBe(count)
    await expect.poll(async () => (await record(page)).count).toBe(count)
    expect(await record(page)).toMatchObject({ byVariant: { [id]: count }, quiz: { answered: { [id]: count }, samples: { correct: {}, answered: {}, history: {} } } })
    await page.goto('./#/medals')
    await expect(page.getByRole('region', { name: 'クイズのメダル' })).toContainText(`${GOALS.filter((g) => g <= count).length} / 11枚`)
  })
}
