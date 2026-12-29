import { useEffect, useState } from 'preact/hooks'
import { playSound, playWave } from '../../sound.ts'
import { colorOf } from './colors.ts'
import { APPROACH, layersOf, layoutOf, LIFT, pouringAt, pourTime, totalTime, TUBE_HEIGHT, type Pouring } from './pouring.ts'
import { pourSound, RATE } from './pour-sound.ts'
import { addTube, advise, isCleared, MAX_ADDED, movesOf, pour, undo, type Advice, type WaterState } from './state.ts'
import { TubeDefs, TubePicture } from './TubePicture.tsx'
import { isComplete, type Pour } from './tubes.ts'
import './water.css'

type Props = { state: WaterState; cleared: boolean; update: (state: WaterState) => void }
/** 直前に注いだ動き。result はその後の状態で、別の操作をしたら動きを打ち切る */
type Action = Pouring & { result: WaterState; started: number }

/** 行き詰まりを知らせるまでの間。注ぐ動きが終わるのを待つ */
const NOTICE_MS = 1300
const SPARKS = [0, 45, 90, 135, 180, 225, 270, 315]
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37 + 9) % 100, delay: (i % 7) * 0.05, turn: (i % 2 ? 1 : -1) * (240 + (i % 5) * 60), drift: ((i * 29) % 60) - 30,
}))

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const messageFor = ({ undo: back, add }: Extract<Advice, { kind: 'stuck' }>) => {
  const ways = [back > 0 && `「元に戻す」を${back}回`, add && `「試験管を追加」を${add}回`].filter(Boolean)
  return `このままではクリアできないようです。${ways.join('か、')}押すと続けられます`
}

export function WaterBoard({ state, cleared, update }: Props) {
  const { tubes } = state
  const [selected, setSelected] = useState<number>()
  const [action, setAction] = useState<Action>()
  const [now, setNow] = useState(0)
  const [guide, setGuide] = useState('')
  const [advice, setAdvice] = useState<{ shownFor: WaterState; content: Advice }>()

  const last = action?.result === state ? action : undefined
  const elapsed = last ? Math.max(0, now - last.started) : 0
  const moving = last && elapsed < totalTime(last.count) ? last : undefined
  const { width, height, places, pitch } = layoutOf(tubes.length)
  const shown = !cleared && advice?.shownFor === state ? advice.content : undefined
  const hint = shown?.kind === 'pour' ? shown : undefined
  const stuck = shown?.kind === 'stuck' ? shown : undefined

  useEffect(() => {
    if (!action || calm()) return
    let frame = requestAnimationFrame(function tick() {
      const time = performance.now()
      setNow(time)
      if (time - action.started < totalTime(action.count)) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [action])

  // 行き詰まったら、ヒントを押さなくても続け方を案内する。
  useEffect(() => {
    if (cleared || !state.history.length) return
    const timer = setTimeout(() => {
      const content = advise(state)
      if (content.kind === 'stuck') setAdvice({ shownFor: state, content })
    }, NOTICE_MS)
    return () => clearTimeout(timer)
  }, [state, cleared])

  function apply(next: WaterState) {
    setSelected(undefined)
    setGuide('')
    if (next !== state) update(next)
  }

  function pourInto({ from, to }: Pour) {
    const next = pour(state, { from, to })
    const count = tubes[from].length - next.tubes[from].length
    const time = performance.now()
    const started = calm() ? time - totalTime(count) : time // 動きを減らす設定では、終わった状態から始める
    setNow(time)
    setAction({ from, to, count, color: tubes[from].at(-1)!, source: tubes[from], target: tubes[to], result: next, started })
    if (!isCleared(next)) { // クリア時は共通画面がクリア音を鳴らす
      const level = tubes[to].length
      playWave(() => pourSound({ level, count }), RATE, calm() ? 0 : APPROACH / 1000)
      if (isComplete(next.tubes[to])) playSound('done', calm() ? 0 : pourTime(count) / 1000)
    }
    apply(next)
  }

  function press(index: number) {
    if (cleared) return
    const tube = tubes[index]
    if (selected === index) { setSelected(undefined); return setGuide('') }
    if (selected !== undefined && pour(state, { from: selected, to: index }) !== state) {
      return pourInto({ from: selected, to: index })
    }
    if (isComplete(tube)) return setGuide('この色は、もうそろっています')
    if (!tube.length) return setGuide('先に、液体が入った試験管を選んでください')
    setGuide(selected === undefined ? '' : 'そこへは注げません。選ぶ試験管を替えました')
    setSelected(index)
  }

  function showHint() {
    const content = advise(state)
    setAdvice({ shownFor: state, content })
    setSelected(undefined)
    setGuide(content.kind === 'pour' ? '光る試験管から、点線の試験管へ注いでください' : '')
  }

  const motion = moving && pouringAt(
    moving, places[moving.from], places[moving.to],
    // 傾けた胴体が画面の外へ出ないよう、広いほうへ伸ばす
    places[moving.to].x > width / 2 ? 1 : -1, elapsed,
  )
  const viewOf = (index: number) => {
    if (motion && moving.from === index) return motion.source
    if (motion && moving.to === index) return motion.target
    const lift = selected === index ? LIFT : 0
    return { x: places[index].x, y: places[index].y - lift, angle: 0, layers: layersOf(tubes[index]), slosh: 0 }
  }
  const nameOf = (index: number) => {
    const tube = tubes[index]
    return [
      `試験管${index + 1}`,
      isComplete(tube) ? `${colorOf(tube[0]).name} 完成` : tube.length ? `上から ${tube.map((c) => colorOf(c).name).reverse().join(' ')}` : '空',
      hint?.from === index ? 'ヒント:ここから' : hint?.to === index ? 'ヒント:ここへ' : '',
    ].filter(Boolean).join(' ')
  }
  // 注いでいる試験管は、ほかの試験管より手前に描く
  const order = tubes.map((_, i) => i).sort((a, b) => Number(a === moving?.from) - Number(b === moving?.from))
  const delay = last && !calm() ? `${pourTime(last.count)}ms` : '0ms'
  const finished = last && isComplete(tubes[last.to]) ? last.to : undefined
  const used = [...new Set(tubes.flat())]

  return (
    <div class="water">
      {!cleared && <p class="water-moves">移動回数 <strong>{movesOf(state)}</strong>回</p>}
      <div class="wood" style={{ '--ratio': width / height }}>
        <div class="rack" data-moving={!!moving} role="group" aria-label="試験管" style={{ '--delay': delay }}>
          <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
            <TubeDefs />
            {[...new Set(places.map(({ y }) => y))].map((y) => (
              <g key={y}>
                <rect x="4" y={y + TUBE_HEIGHT - 1} width={width - 8} height="13" rx="4" fill="#8a5d36" />
                <rect x="4" y={y + TUBE_HEIGHT - 1} width={width - 8} height="4" rx="2" fill="#b98351" />
              </g>
            ))}
            {hint && [hint.from, hint.to].map((index, i) => (
              <rect
                key={i} class={i ? 'mark-to' : 'mark-from'} x={places[index].x - 26} y={places[index].y - 9}
                width="52" height={TUBE_HEIGHT + 15} rx="24"
              />
            ))}
            {motion?.stream && (
              // 暗い色でも流れが見えるよう、明るい縁を付ける
              ['rgb(255 255 255 / 0.55)', colorOf(moving!.color).fill].map((stroke, i) => (
                <line
                  key={i} x1={motion.stream!.x} x2={motion.stream!.x} y1={motion.stream!.top} y2={motion.stream!.bottom}
                  stroke={stroke} stroke-width={i ? 6 : 8.5} stroke-linecap="round"
                />
              ))
            )}
            {order.map((index) => (
              <g key={index} class={cleared ? 'cheer' : ''} style={{ '--order': index }}>
                <g class={finished === index ? 'finished' : ''}>
                  <TubePicture
                    view={viewOf(index)}
                    corked={isComplete(tubes[index]) && !(moving?.to === index && elapsed < pourTime(moving.count))}
                  />
                </g>
              </g>
            ))}
            {motion?.splash && [0, 1, 2, 3].map((n) => {
              const { x, y, phase } = motion.splash!
              const k = (phase + n / 4) % 1
              return (
                <circle
                  key={n} cx={x + (n % 2 ? 1 : -1) * (3 + k * 11)} cy={y - Math.sin(k * Math.PI) * 12} r={2.4 * (1 - k * 0.6)}
                  fill={colorOf(moving!.color).fill}
                />
              )
            })}
            {finished !== undefined && (
              <g key={state.history.length} transform={`translate(${places[finished].x} ${places[finished].y - 4})`}>
                {SPARKS.map((angle) => (
                  <g key={angle} transform={`rotate(${angle})`}>
                    <path class="spark" d="M0 -5 L1.6 -1.6 L5 0 L1.6 1.6 L0 5 L-1.6 1.6 L-5 0 L-1.6 -1.6 Z" />
                  </g>
                ))}
              </g>
            )}
          </svg>
          {places.map(({ x, y }, index) => (
            <button
              key={index} type="button" data-tube={index} disabled={cleared} aria-label={nameOf(index)}
              aria-pressed={selected === index} onClick={() => press(index)}
              style={{
                left: `${((x - pitch / 2) / width) * 100}%`, width: `${(pitch / width) * 100}%`,
                top: `${((y - 22) / height) * 100}%`, height: `${((TUBE_HEIGHT + 40) / height) * 100}%`,
              }}
            />
          ))}
          {cleared && (
            <div class="confetti" aria-hidden="true">
              {CONFETTI.map(({ left, delay, turn, drift }, i) => (
                <i key={i} style={{
                  left: `${left}%`, background: colorOf(used[i % used.length]).fill,
                  '--extra': `${delay}s`, '--turn': `${turn}deg`, '--drift': `${drift}px`,
                }} />
              ))}
            </div>
          )}
        </div>
      </div>
      {!cleared && (
        <>
          <p class="water-guide" role="status">
            {guide || (stuck ? messageFor(stuck) : state.history.length ? '' : '試験管を順に2本押して注ぎ、同じ色を1本にまとめましょう')}
          </p>
          <div class="water-tools" role="group" aria-label="操作">
            <button type="button" class={stuck?.undo ? 'suggested' : ''} disabled={!state.history.length} onClick={() => apply(undo(state))}>
              元に戻す
            </button>
            <button type="button" onClick={showHint}>ヒント</button>
            <button
              type="button" class={stuck?.add ? 'suggested' : ''} disabled={state.added >= MAX_ADDED}
              onClick={() => { playSound('tap'); apply(addTube(state)) }}
            >
              <span>試験管を追加<small>あと{MAX_ADDED - state.added}本</small></span>
            </button>
          </div>
        </>
      )}
    </div>
  )
}
