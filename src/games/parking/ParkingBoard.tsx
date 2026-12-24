import { useRef, useState } from 'preact/hooks'
import { playSound } from '../../sound.ts'
import { CarPicture, KIND_NAMES, PAINTS } from './CarPicture.tsx'
import { rangeOf, type Car } from './lot.ts'
import { nextMove, type Move } from './solver.ts'
import { isCleared, movesOf, shortestFromStart, slide, undo, type ParkingState } from './state.ts'
import './parking.css'

type Props = { state: ParkingState; cleared: boolean; update: (state: ParkingState) => void }
type Drag = { pointer: number; car: number; origin: number; unit: number; from: number; min: number; max: number; at: number }

/** これより短い動きは、スライドではなく押しただけとみなす */
const TAP_PX = 6
/** 排気煙。delay は出る時刻(秒)、at は赤い車の後ろ端からの距離(車の長さを1とする)、drift は流れる向き */
const PUFFS = [
  { delay: 0, at: 0, drift: 1 }, { delay: 0.1, at: 0, drift: -1 }, { delay: 0.2, at: 0, drift: 1 },
  { delay: 0.3, at: 0.02, drift: -1 }, { delay: 0.42, at: 0.1, drift: 1 }, { delay: 0.52, at: 0.25, drift: -1 },
  { delay: 0.6, at: 0.45, drift: 1 }, { delay: 0.68, at: 0.7, drift: -1 }, { delay: 0.74, at: 0.95, drift: 1 },
]
const STEPS: Record<string, { vertical: boolean; step: number }> = {
  ArrowUp: { vertical: true, step: -1 }, ArrowDown: { vertical: true, step: 1 },
  ArrowLeft: { vertical: false, step: -1 }, ArrowRight: { vertical: false, step: 1 },
}

export function ParkingBoard({ state, cleared, update }: Props) {
  const { lot, positions } = state
  const { size, cars } = lot
  const [drag, setDrag] = useState<Drag>()
  const [hint, setHint] = useState<Move & { shownFor: ParkingState }>()
  const [showsShortest, setShowsShortest] = useState(false)
  const [guide, setGuide] = useState('')
  const area = useRef<HTMLDivElement>(null)
  const shownHint = !cleared && hint?.shownFor === state ? hint : undefined

  function apply(next: ParkingState) {
    setGuide('')
    if (next === state) return
    if (!isCleared(next)) playSound('tap') // クリア時は共通画面がクリア音を鳴らす
    update(next)
  }

  const along = (car: Car, event: PointerEvent) => (car.vertical ? event.clientY : event.clientX)

  function grab(event: PointerEvent, car: number) {
    if (cleared || drag || event.button !== 0) return
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    const [min, max] = rangeOf(lot, positions, car)
    setDrag({
      pointer: event.pointerId, car, origin: along(cars[car], event), min, max,
      unit: area.current!.clientWidth / size, from: positions[car], at: positions[car],
    })
  }

  const isDragging = (event: PointerEvent): boolean => drag?.pointer === event.pointerId
  const placeOf = (d: Drag, event: PointerEvent) =>
    Math.min(d.max, Math.max(d.min, d.from + (along(cars[d.car], event) - d.origin) / d.unit))

  function follow(event: PointerEvent) {
    if (drag && isDragging(event)) setDrag({ ...drag, at: placeOf(drag, event) })
  }

  function release(event: PointerEvent) {
    if (!drag || !isDragging(event)) return
    setDrag(undefined)
    if (Math.abs(along(cars[drag.car], event) - drag.origin) >= TAP_PX) {
      return apply(slide(state, drag.car, Math.round(placeOf(drag, event))))
    }
    setGuide(drag.min === drag.max ? 'この車は、今は動かせません' : '車を指で押さえたまま、前後にスライドしてください')
  }

  /** 着信などで操作が中断されたときは、車を元の位置に戻す */
  function cancel(event: PointerEvent) {
    if (isDragging(event)) setDrag(undefined)
  }

  function onKeyDown(event: KeyboardEvent, car: number) {
    const key = STEPS[event.key]
    if (!key || cleared || drag || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    if (key.vertical === cars[car].vertical) apply(slide(state, car, positions[car] + key.step))
  }

  function showHint() {
    const move = nextMove(lot, positions)
    if (!move) return
    setHint({ ...move, shownFor: state })
    setGuide('光る車を、点線の枠まで動かしてください')
  }

  const place = ({ line, length, vertical }: Car, at: number) => {
    const percent = (n: number) => `${(n / size) * 100}%`
    return {
      left: percent(vertical ? line : at), top: percent(vertical ? at : line),
      width: percent(vertical ? 1 : length), height: percent(vertical ? length : 1),
    }
  }
  const nameOf = (car: Car, index: number) => {
    const [row, col] = car.vertical ? [positions[index], car.line] : [car.line, positions[index]]
    return [
      index === 0 ? '赤い車' : `${PAINTS[car.color].name}の${KIND_NAMES[car.kind]}`,
      car.vertical ? '縦向き' : '横向き', `${row + 1}行${col + 1}列`, shownHint?.car === index ? 'ヒント' : '',
    ].filter(Boolean).join(' ')
  }

  return (
    <div class="parking">
      {!cleared && (
        <div class="status">
          <p class="moves">移動回数 <strong>{movesOf(state)}</strong>回</p>
          {showsShortest
            ? <p>最短手数 <strong>{shortestFromStart(state)}</strong>回</p>
            : <button type="button" onClick={() => setShowsShortest(true)}>最短手数を見る</button>}
        </div>
      )}
      <div class="lot" style={{ '--size': size, '--exit-row': cars[0].line }}>
        <div class="exit" aria-hidden="true">出口</div>
        <div ref={area} class="area" role="group" aria-label="駐車場">
          {cars.map((car, i) => (
            <button
              key={i} type="button" data-car={i} aria-label={nameOf(car, i)} disabled={cleared}
              class={[
                'car', drag?.car === i ? 'dragging' : '', shownHint?.car === i ? 'hinted-car' : '',
                cleared && i === 0 ? 'escaping' : '',
              ].filter(Boolean).join(' ')}
              style={{ ...place(car, drag?.car === i ? drag.at : positions[i]), touchAction: 'none' }}
              onPointerDown={(e) => grab(e, i)} onPointerMove={follow} onPointerUp={release}
              onPointerCancel={cancel} onLostPointerCapture={cancel} onKeyDown={(e) => onKeyDown(e, i)}
            >
              <CarPicture car={car} />
            </button>
          ))}
          {cleared && PUFFS.map(({ delay, at, drift }) => (
            <span
              key={delay} class="puff" aria-hidden="true"
              style={{
                left: `${((positions[0] + at * cars[0].length) / size) * 100}%`,
                top: `${((cars[0].line + 0.68) / size) * 100}%`,
                animationDelay: `${delay}s`, '--drift': drift,
              }}
            />
          ))}
          {shownHint && <div class="target" data-testid="target" style={place(cars[shownHint.car], shownHint.to)} />}
        </div>
      </div>
      {!cleared && (
        <>
          <p class="guide" role="status">
            {guide || (state.history.length ? '' : '赤い車を右の出口へ。車は前後にだけ動きます')}
          </p>
          <div class="actions" role="group" aria-label="操作">
            <button type="button" disabled={!state.history.length || !!drag} onClick={() => apply(undo(state))}>元に戻す</button>
            <button type="button" disabled={!!drag} onClick={showHint}>ヒント</button>
          </div>
        </>
      )}
    </div>
  )
}
