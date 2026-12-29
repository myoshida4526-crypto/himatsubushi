import type { Answer, QuizState } from './engine.ts'

export type History = Record<string, { shown: number; last: Answer['outcome']; at: number }>
export type QuizRecord = {
  /** ジャンル別の回答数。スキップは含めない */
  answered: Record<string, number>
  /** 問題のIDごとの、出題回数と直近の結果 */
  history: History
}
type Totals = { count: number; byVariant: Record<string, number>; quiz?: QuizRecord }

/** after が before の続きか。別の画面に残っていた古い途中経過なら false */
export const continues = (before: QuizState, after: QuizState) => after.answers.length >= before.answers.length

/** before より後に答えた分だけを、成績と出題履歴に加える */
export function tally(record: Totals, before: QuizState, after: QuizState) {
  const quiz = (record.quiz ??= { answered: {}, history: {} })
  for (const { id, genre, outcome, at } of after.answers.slice(before.answers.length)) {
    quiz.history[id] = { shown: (quiz.history[id]?.shown ?? 0) + 1, last: outcome, at }
    if (outcome === 'skipped') continue
    quiz.answered[genre] = (quiz.answered[genre] ?? 0) + 1
    if (outcome !== 'correct') continue
    record.count += 1
    record.byVariant[genre] = (record.byVariant[genre] ?? 0) + 1
  }
}

/** 全ジャンルの累計回答数 */
export const answeredOf = ({ quiz }: Pick<Totals, 'quiz'>) =>
  Object.values(quiz?.answered ?? {}).reduce((sum, n) => sum + n, 0)
