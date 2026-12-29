import { useEffect, useState } from 'preact/hooks'
import { GENRES } from '../../quiz/validate.ts'
import { store } from '../../storage/app-store.ts'
import { recoverStash } from '../../storage/stash.ts'
import type { GameRecord } from '../../storage/store.ts'
import { Screen } from '../../ui/Screen.tsx'
import { rateOf } from './engine.ts'
import { genreName, useBank } from './load-bank.ts'
import { historyOf } from './tally.ts'
import './quiz.css'

const PAGE = 30
const RESULTS = { correct: '○ 正解', wrong: '× 不正解', skipped: '− スキップ' }

export function QuizRecordsScreen() {
  const bank = useBank()
  const [record, setRecord] = useState<GameRecord | 'failed'>()
  const [limit, setLimit] = useState(PAGE)
  useEffect(() => {
    recoverStash(store, 'quiz').then(() => store.record('quiz')).then(setRecord, () => setRecord('failed'))
  }, [])
  if (bank === 'failed' || record === 'failed' || !bank || !record) {
    return (
      <Screen title="クイズの成績" back={{ href: '#/records', label: '記録' }}>
        {bank === 'failed' || record === 'failed'
          ? <p class="notice" role="alert">記録を読み込めませんでした</p> : <p role="status">読み込んでいます…</p>}
      </Screen>
    )
  }
  const history = historyOf(record)
  const samples = record.quiz?.samples
  // 収録をやめた問題は、成績には残るが、問題文がないため一覧には出さない。
  const past = bank.questions.filter(({ id }) => history[id]).sort((a, b) => history[b.id].at - history[a.id].at)
  return (
    <Screen title="クイズの成績" back={{ href: '#/records', label: '記録' }}>
      <section class="card" aria-label="ジャンル別成績">
        <h2>ジャンル別成績</h2>
        <table class="quiz-table">
          <thead><tr><th>ジャンル</th><th>正解/回答</th><th>正解率</th><th>出題済み</th></tr></thead>
          <tbody>
            {GENRES.map(({ id, name }) => {
              const sample = bank.sampleGenres.includes(id)
              const [correct, answered] = sample
                ? [samples?.correct[id] ?? 0, samples?.answered[id] ?? 0]
                : [record.byVariant[id] ?? 0, record.quiz?.answered[id] ?? 0]
              const all = bank.questions.filter((q) => q.genre === id)
              return (
                <tr key={id}>
                  <th scope="row">{name}{sample && <small>(見本)</small>}</th><td>{correct}/{answered}</td><td>{rateOf(correct, answered)}</td>
                  <td>{all.filter((q) => history[q.id]).length}/{all.length}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {bank.sampleGenres.length > 0 && (
          <p class="small">「見本」の成績は正式な成績に含めず、正式な問題の収録時に消えます。</p>
        )}
      </section>
      <section class="card" aria-label="出題履歴">
        <h2>出題履歴</h2>
        {past.length ? <p class="small">新しい順。結果は直近のものです。</p> : <p>まだ出題されていません</p>}
        <ol class="quiz-history">
          {past.slice(0, limit).map((q) => (
            <li key={q.id}>
              <p class="small">{genreName(q.genre)} ・ {RESULTS[history[q.id].last]}</p>
              <p>{q.question}</p>
              <p>正解:<strong>{q.answer}</strong></p>
            </li>
          ))}
        </ol>
        {past.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)}>さらに表示</button>}
      </section>
    </Screen>
  )
}
