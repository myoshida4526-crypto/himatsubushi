import { useEffect, useState } from 'preact/hooks'
import { GAMES } from '../games.ts'
import { playSound } from '../sound.ts'
import { store } from '../storage/app-store.ts'
import { goalLabel } from './label.ts'
import { MedalPicture, TitleRibbon } from './MedalPicture.tsx'
import { MASTER_TITLE, TITLES, type Award } from './medals.ts'
import './medals.css'

/** クリアの演出(車の脱出や紙吹雪)が終わってから出す。1問ごとに答えるクイズは、すぐに出す */
const DELAY_MS = { puzzle: 1700, quiz: 250 }
const SHOW_MS = 4000

/** メダルと称号を獲得したときの短い表示。操作は妨げない */
export function Celebration() {
  const [queue, setQueue] = useState<Award[]>([])
  const [shown, setShown] = useState(false)
  const award = queue[0]
  useEffect(() => {
    store.onAward = (next) => setQueue((waiting) => [...waiting, next])
    return () => { store.onAward = undefined }
  }, [])
  useEffect(() => {
    if (!award) return
    let hide: ReturnType<typeof setTimeout> | undefined
    const show = setTimeout(() => {
      setShown(true)
      playSound('medal')
      hide = setTimeout(() => { setShown(false); setQueue((waiting) => waiting.slice(1)) }, SHOW_MS)
    }, award.gameId === 'quiz' ? DELAY_MS.quiz : DELAY_MS.puzzle)
    return () => { clearTimeout(show); clearTimeout(hide) }
  }, [award])

  const goal = award?.goals.at(-1)
  return (
    // 読み上げられるよう、入れ物は常に置いておく。
    <div class="celebration" aria-live="polite">
      {shown && award && goal && (
        <div class="celebration-card">
          {award.title ? <TitleRibbon master={award.master} /> : null}
          <MedalPicture gameId={award.gameId} goal={goal} />
          <div>
            <p class="small">{award.title ? 'メダルと称号を獲得!' : 'メダルを獲得!'}</p>
            <p><strong>{GAMES.find(({ id }) => id === award.gameId)!.name}</strong></p>
            <p><strong>{award.goals.map((g) => goalLabel(award.gameId, g)).join('・')}</strong></p>
            {award.title && <p><strong>「{TITLES[award.gameId]}」</strong></p>}
            {award.master && <p><strong>「{MASTER_TITLE}」</strong></p>}
          </div>
        </div>
      )}
    </div>
  )
}
