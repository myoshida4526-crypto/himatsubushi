import { useEffect, useState } from 'preact/hooks'
import { formatDuration } from '../game/format-duration.ts'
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
    Promise.all(GAMES.map(async ({ id }) => {
      await recoverStash(store, id)
      return store.record(id)
    })).then(setRecords, () => setFailed(true))
  }, [])
  return (
    <Screen title="プレイ記録">
      {failed && <p class="notice" role="alert">記録を読み込めませんでした</p>}
      {records && GAMES.map((game, i) => (
        <section key={game.id} class="card" aria-label={game.name}>
          <h2>{game.name}</h2>
          <dl>
            <div><dt>{game.id === 'quiz' ? '累計正解数' : '累計クリア数'}</dt><dd>{records[i].count}{game.id === 'quiz' ? '問' : '回'}</dd></div>
            <div><dt>累計プレイ時間</dt><dd>{formatDuration(records[i].playMs)}</dd></div>
          </dl>
        </section>
      ))}
    </Screen>
  )
}
