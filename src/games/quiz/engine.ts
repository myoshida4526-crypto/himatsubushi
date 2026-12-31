import { shuffle } from '../../game/shuffle.ts'
import type { Bank, GenreId, Question } from '../../quiz/bank.ts'

export type GenreChoice = GenreId | 'mix'
export type Answer = {
  id: string
  genre: GenreId
  outcome: 'correct' | 'wrong' | 'skipped'
  /** 選んだ選択肢の文 */
  picked?: string
  /** 答えた時刻 */
  at: number
}

/** 形を変えるときは、games.ts の STATE_FORMATS を増やし、storage/check.ts の検査も直す */
export type QuizState = {
  genre: GenreChoice
  /** 問題数。null はエンドレス */
  length: number | null
  /** 出題順。at が今の問題を指す */
  queue: readonly string[]
  at: number
  /** 今の問題の選択肢を表示する順 */
  order: readonly number[]
  /** 答えた(スキップした)問題。成績はここに増えた分だけ記録する */
  answers: readonly Answer[]
  finished: boolean
}

export const COURSES = [
  { id: '10', label: '10問', length: 10 }, { id: '20', label: '20問', length: 20 }, { id: 'endless', label: 'エンドレス', length: null },
] as const

type Random = () => number
const newOrder = (random: Random) => shuffle([0, 1, 2, 3], random)
const poolOf = (bank: Bank, genre: GenreChoice) =>
  bank.questions.filter((q) => genre === 'mix' || q.genre === genre).map(({ id }) => id)

/** 全問を無作為に並べて後ろへ足す。続けて同じ問題にはしない */
function extend(queue: readonly string[], pool: string[], random: Random) {
  const more = shuffle(pool, random)
  if (more.length > 1 && more[0] === queue.at(-1)) more.push(more.shift()!)
  return [...queue, ...more]
}

/** 出した回数の少ない問題から無作為に並べる。全問を出し切るまで、同じ問題は出ない */
export function newQuiz(
  bank: Bank, genre: GenreChoice, length: number | null, shown: Readonly<Record<string, number>>, random: Random = Math.random,
): QuizState {
  const pool = poolOf(bank, genre)
  if (!pool.length) throw new Error('問題がありません')
  let queue: string[] = shuffle(pool, random).sort((a, b) => (shown[a] ?? 0) - (shown[b] ?? 0))
  while (length && queue.length < length) queue = extend(queue, pool, random)
  return { genre, length, queue: length ? queue.slice(0, length) : queue, at: 0, order: newOrder(random), answers: [], finished: false }
}

/** 今の問題。更新で収録されなくなっていれば undefined */
export const questionOf = (s: QuizState, bank: Bank): Question | undefined =>
  bank.questions.find(({ id }) => id === s.queue[s.at])

/** 今の問題に答えた(スキップした)か */
export const isResolved = (s: QuizState) => s.answers.length > s.at
export const isLast = (s: QuizState) => s.length !== null && s.at + 1 >= s.length

/** 選択肢の文で答える。undefined はスキップ。答えた後や選択肢にない文では、同じ状態をそのまま返す */
export function answer(s: QuizState, bank: Bank, picked: string | undefined, at = Date.now()): QuizState {
  const question = questionOf(s, bank)
  if (!question || s.finished || isResolved(s)) return s
  if (picked !== undefined && !question.choices.includes(picked)) return s
  const outcome = picked === undefined ? 'skipped' : picked === question.answer ? 'correct' : 'wrong'
  const { id, genre } = question
  return { ...s, answers: [...s.answers, { id, genre, outcome, ...(picked === undefined ? {} : { picked }), at }] }
}

/** 答えた後に次の問題へ進む。最後の問題なら終える */
export function next(s: QuizState, bank: Bank, random: Random = Math.random): QuizState {
  if (s.finished || !isResolved(s)) return s
  if (isLast(s)) return { ...s, finished: true }
  const at = s.at + 1
  const queue = at < s.queue.length ? s.queue : extend(s.queue, poolOf(bank, s.genre), random)
  return { ...s, at, queue, order: newOrder(random) }
}

/** エンドレスを終える */
export const finish = (s: QuizState): QuizState => (s.length === null ? { ...s, finished: true } : s)

/** 今の問題が収録されなくなっていたら、残りの出題を今ある問題で組み直す */
export function repair(s: QuizState, bank: Bank, random: Random = Math.random): QuizState {
  if (s.finished || questionOf(s, bank)) return s
  if (isResolved(s)) {
    const moved = next(s, bank, random)
    return moved.finished ? moved : repair(moved, bank, random)
  }
  const pool = poolOf(bank, s.genre)
  if (!pool.length) return { ...s, finished: true }
  const done = s.queue.slice(0, s.at)
  const rest = s.queue.slice(s.at).filter((id) => pool.includes(id))
  const spare = shuffle(pool.filter((id) => !done.includes(id) && !rest.includes(id)), random)
  let queue = [...done, ...rest, ...spare]
  while (queue.length < (s.length ?? s.at + 1)) queue = extend(queue, pool, random)
  return { ...s, queue: s.length ? queue.slice(0, s.length) : queue, order: newOrder(random) }
}

/** 間違えた問題を出題順に取り出す。number は何問目か。スキップと、更新で収録をやめた問題は含めない */
export function mistakesOf({ answers }: QuizState, bank: Bank) {
  return answers.flatMap(({ id, outcome, picked }, i) => {
    const question = outcome === 'wrong' ? bank.questions.find((q) => q.id === id) : undefined
    return question ? [{ number: i + 1, picked, question }] : []
  })
}

/** スキップは回答数に含めない */
export function scoreOf({ answers }: QuizState) {
  const count = (outcome: Answer['outcome']) => answers.filter((a) => a.outcome === outcome).length
  return { correct: count('correct'), answered: count('correct') + count('wrong'), skipped: count('skipped') }
}

export const rateOf = (correct: number, answered: number) => (answered ? `${Math.round((correct / answered) * 100)}%` : '—')
