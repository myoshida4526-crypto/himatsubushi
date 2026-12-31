import { useEffect, useRef } from 'preact/hooks'
import type { Bank } from '../../quiz/bank.ts'
import { mistakesOf, type QuizState } from './engine.ts'
import { genreName } from './load-bank.ts'
import './quiz.css'

type Props = { bank: Bank; state: QuizState; onBack: () => void }

/** 終えたばかりのクイズで間違えた問題の一覧。見るだけで、成績には触れない */
export function QuizReview({ bank, state, onBack }: Props) {
  const mistakes = mistakesOf(state, bank)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [])
  const back = <button type="button" onClick={onBack}>結果に戻る</button>
  return (
    <section class="stack quiz-review" aria-label="間違えた問題">
      <h2 ref={heading} tabIndex={-1}>間違えた問題({mistakes.length}問)</h2>
      {back}
      <ol class="stack">
        {mistakes.map(({ number, picked, question }) => (
          <li key={number} class="card">
            <p class="small">{number}問目 ・ {genreName(question.genre)}</p>
            <p class="quiz-review-question">{question.question}</p>
            <dl>
              <div class="miss"><dt><span aria-hidden="true">× </span>あなたの答え</dt><dd>{picked}</dd></div>
              <div class="right"><dt><span aria-hidden="true">○ </span>正解</dt><dd>{question.answer}</dd></div>
            </dl>
            <p>{question.explanation}{question.asOf && ` (${question.asOf}時点)`}</p>
          </li>
        ))}
      </ol>
      {back}
    </section>
  )
}
