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
const noSamples = { correct: {}, answered: {}, history: {}, playMs: 0 }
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
      samples: noSamples,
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

/** 保存された回答から数え直した成績と、累計が一致するか */
async function expectConsistent() {
  const { answers } = (await store.session<QuizState>('quiz'))!.state
  const record = await store.record('quiz')
  expect(record.count).toBe(answers.filter((x) => x.outcome === 'correct').length)
  expect(Object.values(record.quiz!.answered).reduce((x, y) => x + y, 0)).toBe(answers.filter((x) => x.outcome !== 'skipped').length)
  for (const { id, outcome, at } of answers) expect(record.quiz!.history[id]).toMatchObject({ last: outcome, at })
}

test.each([
  ['違う答え', { ...a('kanji-0001', 'correct', 6), picked: '正' }],
  ['スキップ', a('kanji-0001', 'skipped', 6)],
  ['違う問題', a('kanji-0009', 'wrong', 6)],
  ['同じ答えで別の時刻', a('kanji-0001', 'wrong', 60)],
])('別の画面で同じ問題に%sをした回答では上書きせず、保存内容と累計が一致する', async (_, other) => {
  await save('p1', all.slice(0, 2))
  const before = await store.session('quiz')
  expect(await save('p1', [all[0], other], 99)).toEqual({ status: 'stale' })
  // 食い違ったまま先へ進んでも、受け付けない
  expect(await save('p1', [all[0], other, all[2], all[3]], 99)).toEqual({ status: 'stale' })
  expect(await store.session('quiz')).toEqual(before)
  await expectConsistent()
  await save('p1', all)
  await expectConsistent()
})

test('回答数が同じでも、次の問題へ進んだ後に、進む前の状態へは戻さない', async () => {
  const at = (n: number) => store.save('quiz', 'p1', { state: { ...state(all.slice(0, 2)), at: n }, playMs: 0, cleared: false })
  await at(1)
  await at(2)
  expect(await at(1)).toEqual({ status: 'stale' })
  expect((await store.session<QuizState>('quiz'))!.state.at).toBe(2)
  expect(await at(2)).toMatchObject({ status: 'saved' })
})

test('終えたクイズに、別の画面から違う内容が届いても、記録済みとは扱わない', async () => {
  await save('p1', all, 0, true)
  expect(await save('p1', [...all, a('food-0005', 'correct', 9)])).toEqual({ status: 'stale' })
  expect(await save('p1', [all[0], a('kanji-0001', 'correct', 6)], 0, true)).toEqual({ status: 'stale' })
  expect(await save('p1', all, 0, true)).toMatchObject({ status: 'already-cleared' })
  await expectConsistent()
})

test('2つの画面から同時に違う答えが届いても、片方だけを記録する', async () => {
  const other = new Store(store.name)
  const results = await Promise.all([
    save('p1', [a('food-0001', 'correct', 1)]),
    other.save('quiz', 'p1', { state: state([a('food-0001', 'wrong', 2)]), playMs: 0, cleared: false }),
  ])
  expect(results.map((r) => r.status).sort()).toEqual(['saved', 'stale'])
  await expectConsistent()
})

test('食い違う控えは取り込まず、控えを片付ける', async () => {
  await save('p1', all.slice(0, 2))
  writeStash('quiz', { puzzleId: 'p1', progress: { state: state([all[0], a('kanji-0001', 'correct', 6), all[2]]), playMs: 0, cleared: false } })
  await recoverStash(store, 'quiz')
  await expectConsistent()
  expect(localStorage.getItem('himatsubushi:stash:quiz')).toBeNull()
})

test('見本問題の成績・履歴・時間は別枠に記録し、正式な成績に混ぜない', async () => {
  const mixed = [a('food-9001', 'correct', 1), a('kanji-0001', 'correct', 2), a('food-9002', 'wrong', 3), a('food-9003', 'skipped', 4)]
  for (let i = 1; i <= 4; i++) {
    // 見本問題に10ms、正式な問題に100msかけたとする
    await save('p1', mixed.slice(0, i), [0, 10, 110, 120, 130][i], i === 4)
  }
  expect(await store.record('quiz')).toEqual({
    count: 1, byVariant: { kanji: 1 }, playMs: 100,
    quiz: {
      answered: { kanji: 1 }, history: { 'kanji-0001': { shown: 1, last: 'correct', at: 2 } },
      samples: {
        correct: { food: 1 }, answered: { food: 2 }, playMs: 30,
        history: { 'food-9001': { shown: 1, last: 'correct', at: 1 }, 'food-9002': { shown: 1, last: 'wrong', at: 3 }, 'food-9003': { shown: 1, last: 'skipped', at: 4 } },
      },
    },
  })
})

test('ジャンルごとに見本の成績だけを消し、残りの見本・正式な成績・ほかのゲームは変えない', async () => {
  await store.start({ gameId: 'parking', puzzleId: 's', formatVersion: 1, variant: 'easy', initial: 0 })
  await store.save('parking', 's', { state: 1, playMs: 5, cleared: true })
  await save('p1', [a('food-9001', 'correct', 1), a('kanji-9001', 'wrong', 2), a('food-0001', 'correct', 3)], 50)
  const before = await store.record('quiz')
  await store.dropQuizSamples([])
  expect(await store.record('quiz')).toEqual(before)
  await store.dropQuizSamples(['food'])
  await store.dropQuizSamples(['food'])
  const { samples } = before.quiz!
  expect(await store.record('quiz')).toEqual({
    ...before,
    quiz: { ...before.quiz, samples: { correct: {}, answered: { kanji: 1 }, history: { 'kanji-9001': samples.history['kanji-9001'] }, playMs: samples.playMs } },
  })
  await store.dropQuizSamples(['food', 'kanji'])
  expect(await store.record('quiz')).toEqual({ ...before, quiz: { ...before.quiz, samples: noSamples } })
  expect(await store.record('parking')).toEqual({ count: 1, byVariant: { easy: 1 }, playMs: 5 })
})

test('分ける前の版で記録した成績は、すべて見本問題のものとして別枠へ移す', async () => {
  const history = { 'food-9001': { shown: 2, last: 'correct', at: 1 }, 'kanji-9003': { shown: 1, last: 'wrong', at: 2 } }
  const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(store.name); r.onsuccess = () => ok(r.result) })
  const tx = db.transaction('records', 'readwrite')
  tx.objectStore('records').put({ count: 2, byVariant: { food: 2 }, playMs: 70, quiz: { answered: { food: 2, kanji: 1 }, history } }, 'quiz')
  await new Promise((ok) => { tx.oncomplete = ok })
  db.close()
  const moved = { correct: { food: 2 }, answered: { food: 2, kanji: 1 }, history, playMs: 70 }
  expect(await store.record('quiz')).toEqual({ count: 0, byVariant: {}, playMs: 0, quiz: { answered: {}, history: {}, samples: moved } })
  // 移した後に正式な問題へ答えても、もう一度移すことはない
  await save('p1', [a('food-0001', 'correct', 9)])
  expect(await store.record('quiz')).toMatchObject({ count: 1, byVariant: { food: 1 }, quiz: { samples: moved } })
})

test('2つの画面がそれぞれ次へ進んで別の問題に答えても、先に届いた回答だけが残り、累計と一致する', async () => {
  const other = new Store(store.name)
  const move = (s: Store, answers: Answer[], order: number[]) =>
    s.save('quiz', 'p1', { state: { ...state(answers), at: 1, order }, playMs: 0, cleared: false })
  await save('p1', all.slice(0, 1))
  await move(store, all.slice(0, 1), [0, 1, 2, 3])
  await move(other, all.slice(0, 1), [3, 2, 1, 0])
  expect(await move(store, all.slice(0, 2), [0, 1, 2, 3])).toMatchObject({ status: 'saved' })
  expect(await move(other, [all[0], a('science-0001', 'correct', 7)], [3, 2, 1, 0])).toEqual({ status: 'stale' })
  await expectConsistent()
})
