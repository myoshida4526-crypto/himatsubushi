import { CAPACITY, isComplete, isSorted, move, pourable, topRun, type Pour, type Tube } from './tubes.ts'

/** path:クリアまでの手順。dead:どう注いでもクリアできないと確かめた。unknown:調べる上限に達した */
export type Solution = { path: Pour[] } | 'dead' | 'unknown'

/** 並び順だけが違う配置は同じとみなす */
const keyOf = (tubes: readonly Tube[]) =>
  String.fromCharCode(...tubes.map((tube) => tube.reduce((code, color) => code * 16 + color, 0)).sort((a, b) => a - b))

/** 色のかたまりの数。1回注いでも1つしか減らないので、残り手数の目安になる */
const runsOf = (tubes: readonly Tube[]) =>
  tubes.reduce((sum, tube) => sum + tube.reduce((n, color, i) => n + (color === tube[i - 1] ? 0 : 1), 0), 0)

/**
 * 意味のある注ぎ方をすべて挙げる。1色だけの試験管を空の試験管へ移すのは、並び順が変わるだけなので除く。
 * 空の試験管はどれも同じなので、最初の1本だけを使う。
 */
export function usefulPours(tubes: readonly Tube[]): Pour[] {
  const pours: Pour[] = []
  const empty = tubes.findIndex((tube) => !tube.length)
  tubes.forEach((source, from) => {
    if (!source.length || isComplete(source)) return
    const single = topRun(source) === source.length
    tubes.forEach((target, to) => {
      if (target.length ? target.length < CAPACITY && pourable(tubes, { from, to }) : to === empty && !single) {
        pours.push({ from, to })
      }
    })
  })
  return pours
}

/** 残り手数の目安が小さい配置から順に調べ、短めの手順を探す */
export function solve(start: readonly Tube[], limit = 60_000): Solution {
  type Node = { tubes: readonly Tube[]; parent?: Node; pour?: Pour; depth: number }
  const seen = new Set([keyOf(start)])
  const queues: Node[][] = []
  const add = (node: Node) => {
    const priority = node.depth + 3 * runsOf(node.tubes)
    ;(queues[priority] ??= []).push(node)
    return priority
  }
  let best = add({ tubes: start, depth: 0 })
  while (best < queues.length) {
    const node = queues[best]?.pop()
    if (!node) { best++; continue }
    if (isSorted(node.tubes)) {
      const path: Pour[] = []
      for (let at: Node | undefined = node; at?.pour; at = at.parent) path.unshift(at.pour)
      return { path }
    }
    for (const pour of usefulPours(node.tubes)) {
      const tubes = move(node.tubes, pour, pourable(node.tubes, pour))
      const key = keyOf(tubes)
      if (seen.has(key)) continue
      if (seen.size >= limit) return 'unknown'
      seen.add(key)
      best = Math.min(best, add({ tubes, parent: node, pour, depth: node.depth + 1 }))
    }
  }
  return 'dead'
}
