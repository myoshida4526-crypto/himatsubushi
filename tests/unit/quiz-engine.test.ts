import { expect, test } from 'vitest'
import { toBank, type Bank } from '../../src/quiz/bank.ts'
import { answer, finish, isResolved, mistakesOf, newQuiz, next, questionOf, repair, scoreOf, type QuizState } from '../../src/games/quiz/engine.ts'
import { GENRES } from '../../src/quiz/validate.ts'
import { seeded } from './sudoku-helpers.ts'

/** ジャンルごとに count 問ある問題集。正解は必ず「正」 */
const bankOf = (count: number, genres = GENRES.map((g) => g.id)): Bank => ({
  sampleGenres: [],
  questions: genres.flatMap((genre) => Array.from({ length: count }, (_, i) => ({
    id: `${genre}-${String(i + 1).padStart(4, '0')}`, genre, question: `${genre}の${i}`,
    choices: ['正', '誤1', '誤2', '誤3'], answer: '正', explanation: '解説',
  }))),
})
const ids = (s: QuizState) => s.answers.map((a) => a.id)
function play(s: QuizState, bank: Bank, random: () => number, times = Infinity) {
  for (let n = 0; n < times && !s.finished; n++) s = next(answer(s, bank, '正'), bank, random)
  return s
}

test.each([10, 20])('%i問コースは、重複なく指定数を出して終わる', (length) => {
  const bank = bankOf(30)
  for (const genre of ['food', 'mix'] as const) {
    const s = play(newQuiz(bank, genre, length, {}, seeded(length)), bank, seeded(1))
    expect(s.finished).toBe(true)
    expect(new Set(ids(s)).size).toBe(length)
    if (genre === 'food') expect(s.answers.every((a) => a.genre === 'food')).toBe(true)
    else expect(new Set(s.answers.map((a) => a.genre)).size).toBeGreaterThan(3)
    expect(scoreOf(s)).toEqual({ correct: length, answered: length, skipped: 0 })
  }
})

test('ジャンル混合では、全10ジャンルから出る', () => {
  const bank = bankOf(20)
  const s = play(newQuiz(bank, 'mix', null, {}, seeded(3)), bank, seeded(1), 200)
  expect(new Set(s.answers.map((a) => a.genre)).size).toBe(10)
  expect(new Set(ids(s)).size).toBe(200)
})

test('選択肢の並びは毎回変わり、並べ替えても正解の判定は変わらない', () => {
  const bank = bankOf(1, ['food'])
  const random = seeded(5)
  const positions = new Set<number>()
  for (let n = 0; n < 60; n++) {
    const s = newQuiz(bank, 'food', 10, {}, random)
    expect([...s.order].sort()).toEqual([0, 1, 2, 3])
    const shown = s.order.map((i) => questionOf(s, bank)!.choices[i])
    positions.add(shown.indexOf('正'))
    for (const picked of shown) expect(answer(s, bank, picked).answers[0].outcome).toBe(picked === '正' ? 'correct' : 'wrong')
  }
  expect(positions.size).toBe(4)
})

test('回答とスキップは1問につき1回だけで、答えるまで次へ進めない', () => {
  const bank = bankOf(30)
  const s = newQuiz(bank, 'food', 10, {}, seeded(2))
  expect(next(s, bank, seeded(1))).toBe(s)
  const wrong = answer(s, bank, '誤1')
  expect(isResolved(wrong)).toBe(true)
  expect(answer(wrong, bank, '正')).toBe(wrong)
  expect(answer(wrong, bank, undefined)).toBe(wrong)
  expect(answer(s, bank, '存在しない')).toBe(s)
  const skipped = answer(next(wrong, bank, seeded(1)), bank, undefined)
  expect(scoreOf(skipped)).toEqual({ correct: 0, answered: 1, skipped: 1 })
  expect(finish(s).finished).toBe(false) // 問題数の決まったコースは、途中で結果にしない
})

test('まだ出していない問題を先に出し、出し切ってから、出した回数の少ない順に再び出す', () => {
  const bank = bankOf(12, ['food'])
  const shown: Record<string, number> = {}
  const random = seeded(8)
  const order: string[] = []
  for (let n = 0; n < 6; n++) {
    const s = play(newQuiz(bank, 'food', 10, shown, random), bank, random)
    for (const id of ids(s)) { shown[id] = (shown[id] ?? 0) + 1; order.push(id) }
  }
  for (let cycle = 0; cycle < 5; cycle++) expect(new Set(order.slice(cycle * 12, cycle * 12 + 12)).size).toBe(12)
})

test('エンドレスは終えるまで続き、全問を出した後も、同じ問題を続けずに再び出す', () => {
  const bank = bankOf(5, ['food'])
  const s = play(newQuiz(bank, 'food', null, {}, seeded(4)), bank, seeded(6), 52)
  expect(s.finished).toBe(false)
  for (let n = 0; n < 50; n += 5) expect(new Set(ids(s).slice(n, n + 5)).size).toBe(5)
  ids(s).slice(1).forEach((id, i) => expect(id).not.toBe(ids(s)[i]))
  expect(finish(s)).toMatchObject({ finished: true, answers: s.answers })
})

test('収録数がコースの問題数より少なくても、続けて同じ問題を出さずに指定数で終わる', () => {
  for (const count of [2, 7, 13]) {
    const bank = bankOf(count, ['food'])
    const s = play(newQuiz(bank, 'food', 20, {}, seeded(count)), bank, seeded(1))
    expect(s.answers).toHaveLength(20)
    ids(s).slice(1).forEach((id, i) => expect(id).not.toBe(ids(s)[i]))
  }
  expect(() => newQuiz({ questions: [], sampleGenres: [] }, 'food', 10, {}, seeded(1))).toThrow()
})

test('更新で問題がなくなっても、途中のクイズを指定数まで続けられる', () => {
  const bank = bankOf(30)
  for (const resolved of [false, true]) {
    let s = play(newQuiz(bank, 'food', 10, {}, seeded(9)), bank, seeded(1), 3)
    if (resolved) s = answer(s, bank, '正')
    const gone = new Set(s.queue.slice(3))
    const smaller = { ...bank, questions: bank.questions.filter((q) => !gone.has(q.id)) }
    expect(questionOf(s, smaller)).toBeUndefined()
    const fixed = repair(s, smaller, seeded(2))
    expect(questionOf(fixed, smaller)).toBeDefined()
    expect(fixed.answers).toEqual(s.answers)
    const end = play(fixed, smaller, seeded(3))
    expect(end.answers).toHaveLength(10)
    expect(new Set(ids(end)).size).toBe(10)
  }
})

const file = (genre: string, questions: object[]) => ({ name: `${genre}.json`, text: JSON.stringify({ schemaVersion: 1, genre, questions }) })
const raw = (id: string, status: string) => ({
  id, question: `問題${id}`, choices: ['ア', 'イ', 'ウ', 'エ'], answer: 'イ', explanation: '解説', status, sources: [{ title: '根拠' }],
  ...(status === 'verified' ? { verifiedAt: '2026-12-29' } : {}),
})

test('検証済みの問題だけを収録し、検証済みがないジャンルだけ見本問題で補う', () => {
  const bank = toBank(
    [file('food', [raw('food-0001', 'verified'), raw('food-0002', 'draft'), raw('food-0003', 'retired')]), file('kanji', [raw('kanji-0001', 'draft')])],
    [file('food', [raw('food-9001', 'draft')]), file('kanji', [raw('kanji-9001', 'draft'), raw('kanji-9002', 'retired')])],
  )
  expect(bank.questions.map((q) => q.id)).toEqual(['food-0001', 'kanji-9001'])
  expect(bank.sampleGenres).toEqual(['kanji'])
  // 根拠と検証状態は、アプリに含めない
  expect(Object.keys(bank.questions[0]).sort()).toEqual(['answer', 'choices', 'explanation', 'genre', 'id', 'question'])
})
test('検査でエラーになる問題があれば、収録しない', () => {
  expect(() => toBank([file('food', [{ ...raw('food-0001', 'verified'), answer: 'オ' }])], [])).toThrow(/food-0001/)
  expect(() => toBank([file('food', [raw('food-9001', 'verified')])], [])).toThrow(/9001/)
  expect(() => toBank([], [file('food', [raw('food-0001', 'draft')])])).toThrow(/0001/)
})

test('間違えた問題だけを、出題順に、選んだ答えと何問目かを付けて取り出す', () => {
  const bank = bankOf(30)
  let s = newQuiz(bank, 'mix', 10, {}, seeded(4))
  const picks = ['正', '誤2', undefined, '誤1', '正', '正', undefined, '正', '正', '誤3']
  for (const picked of picks) s = next(answer(s, bank, picked), bank, seeded(1))
  expect(s.finished).toBe(true)
  const found = mistakesOf(s, bank)
  expect(found.map(({ number, picked }) => [number, picked])).toEqual([[2, '誤2'], [4, '誤1'], [10, '誤3']])
  expect(found.map(({ question }) => question.id)).toEqual([1, 3, 9].map((i) => s.queue[i]))
})

test('全問正解やスキップだけのとき、間違えた問題はない', () => {
  const bank = bankOf(30)
  expect(mistakesOf(play(newQuiz(bank, 'food', 10, {}, seeded(1)), bank, seeded(1)), bank)).toEqual([])
  const skipped = answer(newQuiz(bank, 'food', 10, {}, seeded(1)), bank, undefined)
  expect(mistakesOf(skipped, bank)).toEqual([])
})

test('エンドレスで同じ問題を2回間違えたら、2回とも出し、収録をやめた問題は除く', () => {
  const bank = bankOf(2, ['food'])
  let s = newQuiz(bank, 'food', null, {}, seeded(1))
  for (let n = 0; n < 4; n++) s = next(answer(s, bank, '誤1'), bank, seeded(n))
  s = finish(s)
  expect(mistakesOf(s, bank).map(({ number }) => number)).toEqual([1, 2, 3, 4])
  const smaller = { ...bank, questions: bank.questions.slice(1) }
  expect(mistakesOf(s, smaller)).toHaveLength(2)
})
