import { useEffect, useState } from 'preact/hooks'
import { formatDuration } from '../game/format-duration.ts'
import { rateOf } from '../games/quiz/engine.ts'
import { cleanSamples } from '../games/quiz/load-bank.ts'
import { answeredOf, sampleAnswers } from '../games/quiz/tally.ts'
import { GAMES } from '../games.ts'
import { store } from '../storage/app-store.ts'
import { recoverStash } from '../storage/stash.ts'
import type { GameRecord } from '../storage/store.ts'
import { Screen } from './Screen.tsx'

/** 合計だけの簡易表示。難易度別やメダルは第6段階で加える */
export function RecordsScreen() {
  const [records, setRecords] = useState<GameRecord[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    void cleanSamples().then(() => Promise.all(GAMES.map(async ({ id }) => {
      await recoverStash(store, id)
      return store.record(id)
    }))).then(setRecords, () => setFailed(true))
  }, [])
  return (
    <Screen title="プレイ記録">
      {failed && <p class="notice" role="alert">記録を読み込めませんでした</p>}
      {records && GAMES.map((game, i) => (
        <section key={game.id} class="card" aria-label={game.name}>
          <h2>{game.name}</h2>
          <dl>
            <div><dt>{game.id === 'quiz' ? '累計正解数' : '累計クリア数'}</dt><dd>{records[i].count}{game.id === 'quiz' ? '問' : '回'}</dd></div>
            {game.id === 'quiz' && (
              <>
                <div><dt>累計回答数</dt><dd>{answeredOf(records[i])}問</dd></div>
                <div><dt>正解率</dt><dd>{rateOf(records[i].count, answeredOf(records[i]))}</dd></div>
              </>
            )}
            <div><dt>累計プレイ時間</dt><dd>{formatDuration(records[i].playMs)}</dd></div>
          </dl>
          {game.id === 'quiz' && sampleAnswers(records[i]) > 0 && <p class="small">見本問題の成績は含みません。</p>}
          {game.id === 'quiz' && <a class="button" href="#/records/quiz">ジャンル別成績・出題履歴</a>}
        </section>
      ))}
    </Screen>
  )
}
