import type { PuzzleDefinition } from '../../game/PuzzleGame.tsx'
import { STATE_FORMATS } from '../../games.ts'
import type { Bank } from '../../quiz/bank.ts'
import { GENRES } from '../../quiz/validate.ts'
import type { Store } from '../../storage/store.ts'
import { COURSES, mistakesOf, newQuiz, rateOf, scoreOf, type GenreChoice, type QuizState } from './engine.ts'
import { genreName } from './load-bank.ts'
import { historyOf } from './tally.ts'
import { QuizBoard } from './QuizBoard.tsx'
import { QuizMenu } from './QuizMenu.tsx'
import { QuizReview } from './QuizReview.tsx'

const CHOICES: GenreChoice[] = ['mix', ...GENRES.map(({ id }) => id)]

export const quizDefinition = (bank: Bank, store: Store): PuzzleDefinition<QuizState> => ({
  gameId: 'quiz', title: 'クイズ', formatVersion: STATE_FORMATS.quiz, scored: true,
  variants: CHOICES.flatMap((genre) => COURSES.map(({ id, label }) => ({ id: `${genre}:${id}`, label: `${genreName(genre)} ${label}` }))),
  create: async (variant) => {
    const [genre, course] = variant.split(':')
    // 出題履歴を読めなくても遊べる。その場合は、出題済みの問題も混ざる。
    const history = await store.record('quiz').then(historyOf, () => ({}))
    const shown = Object.fromEntries(Object.entries(history).map(([id, h]) => [id, h.shown]))
    return newQuiz(bank, genre as GenreChoice, COURSES.find(({ id }) => id === course)!.length, shown)
  },
  isCleared: ({ finished }) => finished,
  stats: (state) => {
    const { correct, answered, skipped } = scoreOf(state)
    return [
      { label: '正解数', value: `${correct}問` }, { label: '回答数', value: `${answered}問` },
      { label: '正解率', value: rateOf(correct, answered) },
      ...(skipped ? [{ label: 'スキップ', value: `${skipped}問` }] : []),
    ]
  },
  words: {
    cleared: 'おつかれさまでした!', next: '同じコースをもう一度', back: 'ジャンル選択に戻る',
    total: () => (bank.sampleGenres.length ? '累計正解数(見本を除く)' : '累計正解数'), unit: '問',
    replace: (label) => `途中のクイズ(${label})を終わりにして、新しく始めますか? ここまでの成績は残ります。`,
    unsaved: '前のクイズの成績をまだ記録できていません。記録を残さずに進みますか?',
    unsavedNotice: '成績を記録できませんでした。',
    stale: '別の画面でこのクイズが進んだか、新しいクイズが始まったため、ここからの回答は記録されません。ジャンル選択に戻ると、記録済みの続きから遊べます。',
  },
  review: {
    label: '間違えた問題を見返す',
    available: (state) => mistakesOf(state, bank).length > 0,
    View: (props) => <QuizReview {...props} bank={bank} />,
  },
  Menu: (props) => <QuizMenu {...props} bank={bank} />,
  Board: (props) => <QuizBoard {...props} bank={bank} />,
})
