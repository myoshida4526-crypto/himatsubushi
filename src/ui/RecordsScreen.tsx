import { useEffect, useState } from 'preact/hooks'
import { formatDuration } from '../game/format-duration.ts'
import { parking } from '../games/parking/definition.ts'
import { rateOf } from '../games/quiz/engine.ts'
import { cleanSamples } from '../games/quiz/load-bank.ts'
import { answeredOf, sampleAnswers } from '../games/quiz/tally.ts'
import { sudoku } from '../games/sudoku/definition.ts'
import { waterSort } from '../games/water/definition.ts'
import { GAMES } from '../games.ts'
import { GOALS, MASTER_TITLE, masterMedal, TITLE_GOAL, TITLES, type Medals } from '../medals/medals.ts'
import { store } from '../storage/app-store.ts'
import { recoverStash } from '../storage/stash.ts'
import type { GameRecord } from '../storage/store.ts'
import { Screen } from './Screen.tsx'

/** 盤面(なければ1行)ごとの、難易度別のクリア数 */
const LEVEL_TABLES = {
  sudoku: ['4×4', '6×6', '9×9'].map((group) => ({ group, cells: sudoku.variants.filter((v) => v.group === group) })),
  parking: [{ group: '', cells: parking.variants }],
  'water-sort': [{ group: '', cells: waterSort.variants }],
}

function LevelTable({ gameId, record }: { gameId: keyof typeof LEVEL_TABLES; record: GameRecord }) {
  const rows = LEVEL_TABLES[gameId]
  const grouped = rows.length > 1
  return (
    <table class="level-table" aria-label="難易度別クリア数">
      <thead><tr>{grouped && <th>盤面</th>}{rows[0].cells.map(({ id, short, label }) => <th key={id} scope="col">{short ?? label}</th>)}</tr></thead>
      <tbody>
        {rows.map(({ group, cells }) => (
          <tr key={group}>
            {grouped && <th scope="row">{group}</th>}
            {cells.map(({ id }) => <td key={id}>{record.byVariant[id] ?? 0}回</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function RecordsScreen() {
  const [loaded, setLoaded] = useState<{ records: GameRecord[]; medals: Medals }>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    void cleanSamples().then(async () => {
      const records = await Promise.all(GAMES.map(async ({ id }) => {
        await recoverStash(store, id)
        return store.record(id)
      }))
      return { records, medals: await store.medals() }
    }).then(setLoaded, () => setFailed(true))
  }, [])
  return (
    <Screen title="プレイ記録">
      {failed && <p class="notice" role="alert">記録を読み込めませんでした</p>}
      {loaded && <MedalSummary medals={loaded.medals} />}
      {loaded && GAMES.map((game, i) => {
        const record = loaded.records[i]
        const quiz = game.id === 'quiz'
        return (
          <section key={game.id} class="card" aria-label={game.name}>
            <h2>{game.name}</h2>
            <dl>
              <div><dt>{quiz ? '累計正解数' : '累計クリア数'}</dt><dd>{record.count}{quiz ? '問' : '回'}</dd></div>
              {quiz && (
                <>
                  <div><dt>累計回答数</dt><dd>{answeredOf(record)}問</dd></div>
                  <div><dt>正解率</dt><dd>{rateOf(record.count, answeredOf(record))}</dd></div>
                </>
              )}
              <div><dt>累計プレイ時間</dt><dd>{formatDuration(record.playMs)}</dd></div>
            </dl>
            {game.id !== 'quiz' && <LevelTable gameId={game.id} record={record} />}
            {quiz && sampleAnswers(record) > 0 && <p class="small">見本問題の成績は含みません。</p>}
            {quiz && <a class="button" href="#/records/quiz">ジャンル別成績・出題履歴</a>}
          </section>
        )
      })}
    </Screen>
  )
}

function MedalSummary({ medals }: { medals: Medals }) {
  const count = GAMES.reduce((total, { id }) => total + Object.keys(medals[id] ?? {}).length, 0)
  const titles = [
    ...(masterMedal(medals) ? [MASTER_TITLE] : []),
    ...GAMES.filter(({ id }) => medals[id]?.[TITLE_GOAL]).map(({ id }) => TITLES[id]),
  ]
  return (
    <section class="card" aria-label="メダル・称号">
      <h2>メダル・称号</h2>
      <dl>
        <div><dt>メダル</dt><dd>{count} / {GAMES.length * GOALS.length}枚</dd></div>
        <div><dt>称号</dt><dd>{titles.length ? titles.map((title) => <span key={title} class="line">{title}</span>) : 'まだありません'}</dd></div>
      </dl>
      <a class="button" href="#/medals">メダル・称号を見る</a>
    </section>
  )
}
