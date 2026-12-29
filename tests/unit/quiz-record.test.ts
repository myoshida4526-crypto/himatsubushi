import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Answer, QuizState } from '../../src/games/quiz/engine.ts'
import { recoverStash, writeStash } from '../../src/storage/stash.ts'
import { Store } from '../../src/storage/store.ts'

let store: Store
let n = 0
const a = (id: string, outcome: Answer['outcome'], at = 1): Answer => ({ id, genre: id.replace(/-\d+$/, '') as Answer['genre'], outcome, at })
const state = (answers: Answer[], finished = false): QuizState =>
  ({ genre: 'mix', length: 10, queue: [], at: answers.length, order: [0, 1, 2, 3], answers, finished })
const begin = (puzzleId: string) =>
  store.start({ gameId: 'quiz', puzzleId, formatVersion: 1, variant: 'mix:10', initial: state([]) })
const save = (puzzleId: string, answers: Answer[], playMs = 0, finished = false) =>
  store.save('quiz', puzzleId, { state: state(answers, finished), playMs, cleared: finished })

beforeEach(async () => {
  store = new Store(`himatsubushi-quiz-test-${n++}`)
  const local = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => local.set(k, v), removeItem: (k: string) => local.delete(k),
  })
  await begin('p1')
})
const all = [a('food-0001', 'correct', 5), a('kanji-0001', 'wrong', 6), a('food-0002', 'skipped', 7), a('food-0003', 'correct', 8)]

test('1問ごとに、正解数・回答数・ジャンル別成績・出題履歴を記録する。スキップは履歴だけに残す', async () => {
  for (let i = 1; i <= all.length; i++) await save('p1', all.slice(0, i), i * 10)
  expect(await store.record('quiz')).toEqual({
    count: 2, byVariant: { food: 2 }, playMs: 40,
    quiz: {
      answered: { food: 2, kanji: 1 },
      history: {
        'food-0001': { shown: 1, last: 'correct', at: 5 }, 'kanji-0001': { shown: 1, last: 'wrong', at: 6 },
        'food-0002': { shown: 1, last: 'skipped', at: 7 }, 'food-0003': { shown: 1, last: 'correct', at: 8 },
      },
    },
  })
})

test('同じ内容の保存・再表示・終了を繰り返しても、二重に数えない', async () => {
  for (let i = 0; i < 3; i++) await save('p1', all)
  store.close()
  store = new Store(store.name)
  await save('p1', all)
  expect(await save('p1', all, 0, true)).toMatchObject({ status: 'saved', variantCount: 2 })
  expect(await save('p1', all, 0, true)).toMatchObject({ status: 'already-cleared', variantCount: 2 })
  const record = await store.record('quiz')
  expect(record.count).toBe(2)
  expect(record.quiz!.answered).toEqual({ food: 2, kanji: 1 })
})

test('別の画面に残っていた古い途中経過では、戻したり数え直したりしない', async () => {
  await save('p1', all)
  expect(await save('p1', all.slice(0, 2))).toEqual({ status: 'stale' })
  await save('p1', all)
  expect((await store.record('quiz')).count).toBe(2)
  expect((await store.session<QuizState>('quiz'))!.state.answers).toHaveLength(4)
})

test('次のクイズで同じ問題に答えると、出題回数と直近の結果を更新し、正解はまた数える', async () => {
  await save('p1', all, 0, true)
  await begin('p2')
  await save('p2', [a('food-0002', 'correct', 20)])
  const record = await store.record('quiz')
  expect(record.count).toBe(3)
  expect(record.quiz!.history['food-0002']).toEqual({ shown: 2, last: 'correct', at: 20 })
})

test('保存できずに控えた回答も、取り込んだときに1回だけ数える', async () => {
  await save('p1', all.slice(0, 1))
  writeStash('quiz', { puzzleId: 'p1', progress: { state: state(all), playMs: 0, cleared: false } })
  await recoverStash(store, 'quiz')
  await recoverStash(store, 'quiz')
  expect((await store.record('quiz')).count).toBe(2)
})

test('クイズの記録は、ほかのゲームの記録に影響しない', async () => {
  await store.start({ gameId: 'sudoku', puzzleId: 's', formatVersion: 1, variant: '4x4-easy', initial: 0 })
  await store.save('sudoku', 's', { state: 1, playMs: 5, cleared: true })
  await save('p1', all)
  expect(await store.record('sudoku')).toEqual({ count: 1, byVariant: { '4x4-easy': 1 }, playMs: 5 })
})
