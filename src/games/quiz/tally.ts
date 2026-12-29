import { isSample } from '../../quiz/validate.ts'
import type { Answer, QuizState } from './engine.ts'

export type History = Record<string, { shown: number; last: Answer['outcome']; at: number }>
export type QuizRecord = {
  /** ジャンル別の回答数。スキップは含めない */
  answered: Record<string, number>
  /** 問題のIDごとの、出題回数と直近の結果 */
  history: History
  /** 見本問題の成績。正式な成績に混ぜず、そのジャンルの正式な問題を収録したときに消す */
  samples: { correct: Record<string, number>; answered: Record<string, number>; history: History; playMs: number }
}
/** quiz.samples がないのは、見本問題しかなかった版の記録 */
type Totals = { count: number; byVariant: Record<string, number>; playMs: number; quiz?: QuizRecord }

const isSameAnswer = (a: Answer, b: Answer | undefined) =>
  a.id === b?.id && a.outcome === b.outcome && a.picked === b.picked && a.at === b.at

/**
 * after が before の続きか。別の画面で違う答えをした、または古いままの途中経過なら false。
 * 回答の数だけでなく内容も比べる。答えた時刻も含むため、別の画面で同じ答えを選んでも続きとはみなさない。
 */
export const continues = (before: QuizState, after: QuizState) =>
  after.at >= before.at && before.answers.every((answer, i) => isSameAnswer(answer, after.answers[i]))

/** 終えたクイズの保存を、同じ内容で繰り返したか */
export const isSameProgress = (before: QuizState, after: QuizState) =>
  continues(before, after) && continues(after, before) && before.finished === after.finished

const emptySamples = (): QuizRecord['samples'] => ({ correct: {}, answered: {}, history: {}, playMs: 0 })

/** 見本問題の成績を分ける前の版の記録は、すべて見本問題のものなので別枠へ移す */
export function separateSamples<R extends Totals>(record: R): R {
  const { quiz } = record
  if (quiz?.samples) return record
  if (quiz && Object.keys(quiz.history).every(isSample)) {
    const samples = { correct: record.byVariant, answered: quiz.answered, history: quiz.history, playMs: record.playMs }
    return { ...record, count: 0, byVariant: {}, playMs: 0, quiz: { answered: {}, history: {}, samples } }
  }
  return { ...record, quiz: { answered: {}, history: {}, ...quiz, samples: emptySamples() } }
}

/** 指定したジャンルの見本問題の成績だけを消す */
export function dropSamples<R extends Totals>(record: R, genres: readonly string[]): R {
  const quiz = record.quiz!
  const keep = <T>(values: Record<string, T>, genreOf = (key: string) => key) =>
    Object.fromEntries(Object.entries(values).filter(([key]) => !genres.includes(genreOf(key))))
  const history = keep(quiz.samples.history, (id) => id.slice(0, -5))
  const samples = Object.keys(history).length
    ? { correct: keep(quiz.samples.correct), answered: keep(quiz.samples.answered), history, playMs: quiz.samples.playMs }
    : emptySamples()
  return { ...record, quiz: { ...quiz, samples } }
}

/** before より後に答えた分だけを、成績と出題履歴に加える。record は separateSamples を通したもの */
export function tally(record: Totals, before: QuizState, after: QuizState, addedMs: number) {
  const quiz = record.quiz!
  const { samples } = quiz
  const added = after.answers.slice(before.answers.length)
  // 時間は、答えた問題か、今見ている問題のほうに加える。
  const current = added.at(-1)?.id ?? before.queue[before.at] ?? before.answers.at(-1)?.id
  if (current && isSample(current)) samples.playMs += addedMs
  else record.playMs += addedMs
  for (const { id, genre, outcome, at } of added) {
    const target = isSample(id) ? samples : { correct: record.byVariant, answered: quiz.answered, history: quiz.history }
    target.history[id] = { shown: (target.history[id]?.shown ?? 0) + 1, last: outcome, at }
    if (outcome === 'skipped') continue
    target.answered[genre] = (target.answered[genre] ?? 0) + 1
    if (outcome !== 'correct') continue
    target.correct[genre] = (target.correct[genre] ?? 0) + 1
    if (target !== samples) record.count += 1
  }
}

const sum = (values: Record<string, number> = {}) => Object.values(values).reduce((total, n) => total + n, 0)
/** 正式な問題の、全ジャンルの累計回答数 */
export const answeredOf = ({ quiz }: Pick<Totals, 'quiz'>) => sum(quiz?.answered)
export const sampleAnswers = ({ quiz }: Pick<Totals, 'quiz'>) => sum(quiz?.samples.answered)
/** 正式な問題と見本問題を合わせた出題履歴 */
export const historyOf = ({ quiz }: Pick<Totals, 'quiz'>): History => ({ ...quiz?.history, ...quiz?.samples.history })
