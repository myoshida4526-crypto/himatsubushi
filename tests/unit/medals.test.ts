import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { newQuiz, answer, next } from '../../src/games/quiz/engine.ts'
import { GAMES, type GameId } from '../../src/games.ts'
import { GOALS, masterMedal, type Award } from '../../src/medals/medals.ts'
import type { Bank } from '../../src/quiz/bank.ts'
import { Store, type GameRecord } from '../../src/storage/store.ts'

let store: Store
let awards: Award[]
let n = 0
beforeEach(() => {
  store = new Store(`medals-${n++}`)
  awards = []
  store.onAward = (award) => awards.push(award)
})
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

const record = (count: number): GameRecord => ({ count, byVariant: count ? { easy: count } : {}, playMs: 0 })
const seed = (records: Partial<Record<GameId, GameRecord>>) => store.replaceAll({ records, sessions: {}, medals: {} })
let puzzle = 0
async function clear(gameId: GameId = 'sudoku', replay = false) {
  const puzzleId = `p${puzzle++}`
  await store.start({ gameId, puzzleId, formatVersion: 1, variant: 'easy', initial: 0, replay })
  return () => store.save(gameId, puzzleId, { state: 1, playMs: 0, cleared: true })
}
const goals = async (gameId: GameId) => Object.keys((await store.medals())[gameId] ?? {}).map(Number)

test('到達数は仕様どおりの11種類', () => {
  expect(GOALS).toEqual([1, 10, 30, 50, 70, 100, 200, 300, 500, 777, 1000])
})

test('1回から1,000回まで1回ずつクリアすると、到達した瞬間にだけ1枚ずつ付く', { timeout: 60_000 }, async () => {
  const at: number[] = []
  for (let count = 1; count <= 1001; count++) {
    await (await clear())()
    if (awards.length > at.length) at.push(count)
    expect(awards.length).toBe(at.length)
  }
  expect(at).toEqual(GOALS)
  expect(awards.map((a) => a.goals)).toEqual(GOALS.map((goal) => [goal]))
  expect(awards.map((a) => a.title)).toEqual(GOALS.map((goal) => goal === 1000))
  expect(await goals('sudoku')).toEqual(GOALS)
})

test.each(['sudoku', 'parking', 'water-sort'] as const)('%s:各到達点の1回前では付かず、到達すると付く', async (gameId) => {
  for (const goal of GOALS) {
    await seed({ [gameId]: record(goal - 1) })
    expect(await goals(gameId)).toEqual(GOALS.filter((g) => g < goal))
    awards = []
    await (await clear(gameId))()
    expect(awards).toEqual([{ gameId, goals: [goal], title: goal === 1000, master: false }])
  }
})

test('獲得日は獲得した時刻で、その後のクリアや開き直しで変わらない', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1000 })
  await (await clear())()
  vi.setSystemTime(5000)
  await (await clear())()
  store.close()
  expect(await new Store(store.name).medals()).toEqual({ sudoku: { 1: { at: 1000 } } })
})

test('再送や、2つの画面から同時に届いたクリアでも、1回だけ付く', async () => {
  const save = await clear()
  await Promise.all([save(), save()])
  await save()
  expect(awards).toHaveLength(1)
})

test('再挑戦のクリアでは付かない', async () => {
  await seed({ parking: record(9) })
  await store.medals()
  await (await clear('parking', true))()
  expect(awards).toEqual([])
  expect(await goals('parking')).toEqual([1])
  await (await clear('parking'))()
  expect(awards).toMatchObject([{ goals: [10] }])
})

test('保存に失敗したときは付かず知らせもせず、再試行で1回だけ付く', async () => {
  const save = await clear()
  const put = IDBObjectStore.prototype.put
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (key === 'medals') throw new Error('容量不足')
    return put.call(this, value, key)
  })
  await expect(save()).rejects.toThrow('容量不足')
  expect(awards).toEqual([])
  spy.mockRestore()
  expect((await store.record('sudoku')).count).toBe(0)
  expect(await store.medals()).toEqual({})
  await save()
  expect(awards).toHaveLength(1)
})

test('メダルがなかった版の記録からは、到達済みの分を「以前」として付け、演出は出さない', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 7000 })
  await seed({ sudoku: record(35), quiz: record(0) })
  const before = await store.record('sudoku')
  expect(await store.medals()).toEqual({ sudoku: { 1: { at: 7000, before: true }, 10: { at: 7000, before: true }, 30: { at: 7000, before: true } } })
  expect(awards).toEqual([])
  expect(await store.record('sudoku')).toEqual(before)
  vi.setSystemTime(9000)
  expect((await store.medals()).sudoku![1]).toEqual({ at: 7000, before: true })
})

test('メダルの画面を開く前に次の到達点に達しても、新しく達した分だけを知らせる', async () => {
  await seed({ sudoku: record(29) })
  await (await clear())()
  expect(awards).toMatchObject([{ goals: [30] }])
  expect((await store.medals()).sudoku).toMatchObject({ 1: { before: true }, 10: { before: true }, 30: {} })
  expect((await store.medals()).sudoku![30].before).toBeUndefined()
})

test('4部門すべてが1,000に達したときだけ総合称号になり、獲得日は最後に達した日', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1000 })
  await seed({ sudoku: record(1000), parking: record(1000), quiz: record(1000), 'water-sort': record(998) })
  await store.medals()
  await (await clear('water-sort'))()
  expect(awards).toEqual([])
  expect(masterMedal(await store.medals())).toBeUndefined()
  vi.setSystemTime(5000)
  await (await clear('water-sort'))()
  expect(awards).toEqual([{ gameId: 'water-sort', goals: [1000], title: true, master: true }])
  expect(masterMedal(await store.medals())).toEqual({ at: 5000 })
  await (await clear('sudoku'))()
  expect(awards).toHaveLength(1)
})

test('クイズは正式な問題の正解だけで付き、見本問題・不正解・スキップでは付かない', async () => {
  const bankOf = (from: number): Bank => ({
    sampleGenres: [],
    questions: Array.from({ length: 12 }, (_, i) => ({
      id: `food-${String(from + i).padStart(4, '0')}`, genre: 'food', question: `問${i}`, choices: ['正', 'あ', 'い', 'う'], answer: '正', explanation: '',
    })),
  })
  async function play(bank: Bank, picks: (string | undefined)[]) {
    let state = newQuiz(bank, 'food', 20, {})
    const puzzleId = `q${puzzle++}`
    await store.start({ gameId: 'quiz', puzzleId, formatVersion: 1, variant: 'food:20', initial: state })
    for (const pick of picks) {
      state = answer(state, bank, pick)
      await store.save('quiz', puzzleId, { state, playMs: 0, cleared: false })
      state = next(state, bank)
    }
  }
  await play(bankOf(9001), Array(12).fill('正'))
  expect(awards).toEqual([])
  expect(await store.medals()).toEqual({})
  await play(bankOf(1), ['あ', undefined])
  expect(awards).toEqual([])
  await play(bankOf(1), Array(10).fill('正'))
  expect(awards.map((a) => a.goals)).toEqual([[1], [10]])
  expect(GAMES).toHaveLength(4)
})
