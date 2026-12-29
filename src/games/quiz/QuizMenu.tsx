import { useState } from 'preact/hooks'
import type { Bank } from '../../quiz/bank.ts'
import { GENRES } from '../../quiz/validate.ts'
import { COURSES, type GenreChoice } from './engine.ts'
import { genreName } from './load-bank.ts'
import './quiz.css'

/** 前に選んだジャンル。続けて遊ぶときに選び直さなくて済むよう、アプリを閉じるまで覚えておく */
let lastGenre: GenreChoice = 'mix'

export function QuizMenu({ bank, busy, choose }: { bank: Bank; busy: boolean; choose: (variant: string) => void }) {
  const [genre, setGenre] = useState(lastGenre)
  const choices: GenreChoice[] = ['mix', ...GENRES.map(({ id }) => id).filter((id) => bank.questions.some((q) => q.genre === id))]
  return (
    <>
      <section class="level-group">
        <h2 id="quiz-genre">ジャンル</h2>
        <div class="quiz-genres" role="group" aria-labelledby="quiz-genre">
          {choices.map((id) => (
            <button key={id} type="button" aria-pressed={genre === id} onClick={() => { lastGenre = id; setGenre(id) }}>
              {genreName(id)}
            </button>
          ))}
        </div>
      </section>
      <section class="level-group">
        <h2 id="quiz-course">コースを選んで開始</h2>
        <div class="actions" role="group" aria-labelledby="quiz-course">
          {COURSES.map(({ id, label }) => (
            <button key={id} type="button" class="primary" disabled={busy} onClick={() => choose(`${genre}:${id}`)}>{label}</button>
          ))}
        </div>
      </section>
      {bank.sampleGenres.length > 0 && (
        <p class="small">
          {bank.sampleGenres.length === GENRES.length ? 'すべてのジャンル' : bank.sampleGenres.map(genreName).join('・')}
          は、動作確認用の見本問題です。見本の成績は正式な成績に含めず、正式な問題の収録時に消えます。
        </p>
      )}
    </>
  )
}
