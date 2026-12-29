import { solve } from './solver.ts'
import { isSorted, move, pourable, type Pour, type Tube } from './tubes.ts'

export const MAX_ADDED = 2

/** 形を変えるときは、games.ts の STATE_FORMATS を増やし、storage/check.ts の検査も直す */
export type WaterState = {
  tubes: readonly Tube[]
  /** 追加した空の試験管の数。追加した試験管は末尾に並ぶ */
  added: number
  /** 元に戻すための操作の記録。count は注いだ段数 */
  history: readonly ((Pour & { count: number }) | 'add')[]
}

export const newGame = (tubes: readonly Tube[]): WaterState => ({ tubes, added: 0, history: [] })

/** 注ぐ。注げない組合せなら、同じ状態をそのまま返す */
export function pour(s: WaterState, { from, to }: Pour): WaterState {
  const count = pourable(s.tubes, { from, to })
  if (!count) return s
  return { ...s, tubes: move(s.tubes, { from, to }, count), history: [...s.history, { from, to, count }] }
}

export function addTube(s: WaterState): WaterState {
  if (s.added >= MAX_ADDED) return s
  return { tubes: [...s.tubes, []], added: s.added + 1, history: [...s.history, 'add'] }
}

/** 直前の注水、または試験管の追加を取り消す */
export function undo(s: WaterState): WaterState {
  const last = s.history.at(-1)
  if (!last) return s
  const history = s.history.slice(0, -1)
  if (last === 'add') return { tubes: s.tubes.slice(0, -1), added: s.added - 1, history }
  return { ...s, tubes: move(s.tubes, { from: last.to, to: last.from }, last.count), history }
}

/** 移動回数。元に戻した分と、試験管の追加は数えない */
export const movesOf = (s: WaterState) => s.history.filter((step) => step !== 'add').length

export const isCleared = (s: WaterState) => isSorted(s.tubes)

/**
 * pour:クリアにつながる次の注ぎ方。
 * stuck:このままではクリアできない。undo は続けられる所まで戻す回数、add は追加すれば続けられる本数
 */
export type Advice = ({ kind: 'pour' } & Pour) | { kind: 'stuck'; undo: number; add?: number }

const keyOf = (tubes: readonly Tube[]) => tubes.map((tube) => tube.join()).join('/')
/** 最後に見つけた手順。続けて従えるよう、途中の配置ごとの次の注ぎ方を覚えておく */
let plan = new Map<string, Pour>()

const solvable = (tubes: readonly Tube[]) => typeof solve(tubes) !== 'string'

export function advise(s: WaterState): Advice {
  const known = plan.get(keyOf(s.tubes))
  if (known) return { kind: 'pour', ...known }
  const solution = solve(s.tubes)
  if (typeof solution !== 'string' && solution.path.length) {
    plan = new Map()
    let tubes = s.tubes
    for (const next of solution.path) {
      plan.set(keyOf(tubes), next)
      tubes = move(tubes, next, pourable(tubes, next))
    }
    return { kind: 'pour', ...solution.path[0] }
  }
  let undoCount = 0
  for (let back = s; back.history.length && !solvable(back.tubes); undoCount++) back = undo(back)
  const extra = Array.from({ length: MAX_ADDED - s.added }, (_, i) => i + 1)
  const add = extra.find((n) => solvable([...s.tubes, ...Array<Tube>(n).fill([])]))
  return { kind: 'stuck', undo: undoCount, add }
}
