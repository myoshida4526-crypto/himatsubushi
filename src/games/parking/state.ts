import { isEscaped, rangeOf, type Lot, type Positions } from './lot.ts'
import { shortestMoves } from './solver.ts'

/** 形を変えるときは、games.ts の STATE_FORMATS を増やし、storage/check.ts の検査も直す */
export type ParkingState = {
  lot: Lot
  positions: Positions
  /** 元に戻すための、動かした車と動かす前の位置 */
  history: readonly { car: number; from: number }[]
}

export const newGame = ({ lot, positions }: { lot: Lot; positions: Positions }): ParkingState =>
  ({ lot, positions, history: [] })

/** 車を to まで動かす。動けない位置や、同じ位置なら、同じ状態をそのまま返す */
export function slide(s: ParkingState, car: number, to: number): ParkingState {
  const from = s.positions[car]
  const [min, max] = rangeOf(s.lot, s.positions, car)
  if (to === from || to < min || to > max || !Number.isInteger(to)) return s
  return { ...s, positions: s.positions.with(car, to), history: [...s.history, { car, from }] }
}

export function undo(s: ParkingState): ParkingState {
  const last = s.history.at(-1)
  return last ? { ...s, positions: s.positions.with(last.car, last.from), history: s.history.slice(0, -1) } : s
}

/** 移動回数。元に戻した分は数えない */
export const movesOf = (s: ParkingState) => s.history.length

export const isCleared = (s: ParkingState) => isEscaped(s.lot, s.positions)

const shortest = new WeakMap<Lot, number>()

/** 初期配置から脱出までの最短手数。初期配置は、動かした記録を逆にたどって求める */
export function shortestFromStart({ lot, positions, history }: ParkingState): number {
  let moves = shortest.get(lot)
  if (moves === undefined) {
    moves = shortestMoves(lot, history.reduceRight((p, { car, from }) => p.with(car, from), positions))!
    shortest.set(lot, moves)
  }
  return moves
}
