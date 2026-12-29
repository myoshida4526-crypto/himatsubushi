import { useEffect, useState } from 'preact/hooks'
import { cleanSamples } from '../games/quiz/load-bank.ts'
import { GAMES } from '../games.ts'
import { store } from '../storage/app-store.ts'
import { recoverStash } from '../storage/stash.ts'
import { formatDate } from '../ui/format-date.ts'
import { Screen } from '../ui/Screen.tsx'
import { goalLabel } from './label.ts'
import { EmptyMedal, MedalPicture, TitleRibbon } from './MedalPicture.tsx'
import { GOALS, MASTER_TITLE, masterMedal, TITLE_GOAL, TITLES, type Medal, type Medals } from './medals.ts'
import './medals.css'

const dateOf = ({ at, before }: Medal) => <>{formatDate(at)}{before && <span class="nowrap"> 以前</span>}</>

export function MedalsScreen() {
  const [medals, setMedals] = useState<Medals | 'failed'>()
  useEffect(() => {
    void cleanSamples()
      .then(async () => {
        for (const { id } of GAMES) await recoverStash(store, id)
        return store.medals()
      })
      .then(setMedals, () => setMedals('failed'))
  }, [])
  const back = { href: '#/records', label: '記録' }
  if (!medals || medals === 'failed') {
    return (
      <Screen title="メダル・称号" back={back}>
        {medals ? <p class="notice" role="alert">記録を読み込めませんでした</p> : <p role="status">読み込んでいます…</p>}
      </Screen>
    )
  }
  const titles = [
    ...GAMES.map(({ id, name }) => ({ title: TITLES[id], how: `${name} 1,000${id === 'quiz' ? '問正解' : '問クリア'}`, medal: medals[id]?.[TITLE_GOAL], master: false })),
    { title: MASTER_TITLE, how: '4つの称号をすべて獲得', medal: masterMedal(medals), master: true },
  ]
  return (
    <Screen title="メダル・称号" back={back}>
      {GAMES.map(({ id, name }) => {
        const owned = medals[id] ?? {}
        return (
          <section key={id} class="card" aria-label={`${name}のメダル`}>
            <h2>{name}<span class="small">{GOALS.filter((goal) => owned[goal]).length} / {GOALS.length}枚</span></h2>
            <ul class="medals">
              {GOALS.map((goal) => {
                const medal = owned[goal]
                return (
                  <li key={goal} class={medal ? 'owned' : undefined}>
                    {medal ? <MedalPicture gameId={id} goal={goal} /> : <EmptyMedal gameId={id} />}
                    <span>{goalLabel(id, goal)}</span>
                    <small>{medal ? dateOf(medal) : '未獲得'}</small>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      <section class="card" aria-label="称号">
        <h2>称号</h2>
        <ul class="titles">
          {titles.map(({ title, how, medal, master }) => (
            <li key={title} class={medal ? 'owned' : undefined}>
              {medal && <TitleRibbon master={master} />}
              <div><strong>{title}</strong><small>{how}</small><small>{medal ? <>獲得日 {dateOf(medal)}</> : '未獲得'}</small></div>
            </li>
          ))}
        </ul>
      </section>
    </Screen>
  )
}
