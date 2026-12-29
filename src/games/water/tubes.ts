/** 試験管1本に入る段数 */
export const CAPACITY = 4

/** 試験管の中身。色の番号(1〜)を下から順に並べる */
export type Tube = readonly number[]
export type Pour = { from: number; to: number }

/** いちばん上の色が、上から何段続いているか */
export function topRun(tube: Tube) {
  let run = 0
  while (run < tube.length && tube[tube.length - 1 - run] === tube[tube.length - 1]) run++
  return run
}

/** 1色だけで満たされた試験管。栓をして、それ以上動かさない */
export const isComplete = (tube: Tube) => tube.length === CAPACITY && topRun(tube) === CAPACITY

/** 注げる段数。注げないときは0 */
export function pourable(tubes: readonly Tube[], { from, to }: Pour) {
  const source = tubes[from]
  const target = tubes[to]
  if (!source || !target || from === to || !source.length || isComplete(source)) return 0
  if (target.length && target.at(-1) !== source.at(-1)) return 0
  return Math.min(topRun(source), CAPACITY - target.length)
}

/** 上から count 段を移す。注げるかどうかは確かめない */
export const move = (tubes: readonly Tube[], { from, to }: Pour, count: number): Tube[] =>
  tubes.map((tube, i) =>
    i === from ? tube.slice(0, tube.length - count)
      : i === to ? [...tube, ...tubes[from].slice(tubes[from].length - count)] : tube)

export const isSorted = (tubes: readonly Tube[]) => tubes.every((tube) => !tube.length || isComplete(tube))
