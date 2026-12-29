import { useEffect, useRef } from 'preact/hooks'
import type { Bank } from '../../quiz/bank.ts'
import { playSound } from '../../sound.ts'
import { answer, finish, isLast, isResolved, next, questionOf, repair, scoreOf, type QuizState } from './engine.ts'
import { genreName } from './load-bank.ts'
import './quiz.css'

type Props = { bank: Bank; state: QuizState; cleared: boolean; update: (state: QuizState) => void }

/** 答えた直後の連打で、解説を見ないまま次へ進まないようにする時間 */
const GUARD_MS = 350
const RESULTS = { correct: '正解!', wrong: '残念!', skipped: 'スキップしました' }

export function QuizBoard({ bank, state, cleared, update }: Props) {
  const question = questionOf(state, bank)
  const resolved = isResolved(state)
  const result = resolved ? state.answers[state.at] : undefined
  const answeredAt = useRef(-Infinity)
  const acted = useRef<QuizState | undefined>(undefined)
  const card = useRef<HTMLElement>(null)
  const forward = useRef<HTMLButtonElement>(null)
  const { correct, skipped } = scoreOf(state)

  // アプリの更新で今の問題がなくなっていたら、残りの出題を組み直す。
  useEffect(() => {
    if (!question && !cleared) update(repair(state, bank))
  }, [question, cleared])
  // 答えたら解説と「次へ」が見える位置まで送り、次の問題では先頭へ戻す。
  useEffect(() => {
    if (resolved) forward.current?.scrollIntoView({ block: 'nearest' })
    else if (state.at) {
      card.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [resolved, state.at])

  if (cleared || !question) return null

  /** 描き直す前の連打で、同じ状態から別の回答を作らないよう、最初の操作だけを受け付ける */
  function commit(after: QuizState) {
    if (after === state || acted.current === state) return false
    acted.current = state
    update(after)
    return true
  }
  function choose(picked: string | undefined) {
    const after = answer(state, bank, picked)
    if (!commit(after)) return
    answeredAt.current = performance.now()
    if (picked !== undefined) playSound(after.answers.at(-1)!.outcome === 'correct' ? 'done' : 'wrong')
  }
  function proceed() {
    if (performance.now() - answeredAt.current < GUARD_MS) return
    commit(next(state, bank))
  }

  return (
    <div class="quiz">
      <p class="quiz-progress">
        <span><strong>{state.at + 1}</strong>{state.length ? ` / ${state.length}問` : '問目'}</span>
        <span>正解 <strong>{correct}</strong>{skipped > 0 && ` ・ スキップ ${skipped}`}</span>
      </p>
      <section ref={card} class="card quiz-question" tabIndex={-1} aria-label="問題">
        <p class="small">{genreName(question.genre)}</p>
        <p data-question={question.id}>{question.question}</p>
      </section>
      <div class="quiz-choices" role="group" aria-label="選択肢">
        {state.order.map((index) => {
          const choice = question.choices[index]
          const mark = !result ? '' : choice === question.answer ? 'right' : choice === result.picked ? 'miss' : 'rest'
          return (
            <button key={index} type="button" class={mark} aria-disabled={resolved} onClick={() => choose(choice)}>
              <span>{choice}</span>
              {mark === 'right' && <b role="img" aria-label="正解">○</b>}
              {mark === 'miss' && <b role="img" aria-label="あなたの答え">×</b>}
            </button>
          )
        })}
      </div>
      {result ? (
        <>
          <section class={`card quiz-result ${result.outcome}`} role="status">
            <h2>{RESULTS[result.outcome]}</h2>
            <p>正解は「<strong>{question.answer}</strong>」</p>
            <p>{question.explanation}{question.asOf && ` (${question.asOf}時点)`}</p>
          </section>
          <button ref={forward} type="button" class="primary" onClick={proceed}>{isLast(state) ? '結果を見る' : '次へ'}</button>
        </>
      ) : <button type="button" onClick={() => choose(undefined)}>スキップして正解を見る</button>}
      {state.length === null && <button type="button" onClick={() => commit(finish(state))}>終了して結果を見る</button>}
    </div>
  )
}
