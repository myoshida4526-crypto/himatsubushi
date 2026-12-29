import type { Pour, Tube } from '../../src/games/water/tubes.ts'

/** アプリとは別に、規則だけから1段ずつ注ぐ。規則に反するときは例外を投げる */
export function pourByRule(tubes: readonly Tube[], { from, to }: Pour): number[][] {
  const next = tubes.map((tube) => [...tube])
  const color = next[from]?.at(-1)
  if (from === to || color === undefined || !next[to]) throw new Error('注げない組合せ')
  if (next[to].length && next[to].at(-1) !== color) throw new Error('違う色の上には注げない')
  if (next[to].length >= 4) throw new Error('いっぱいの試験管には注げない')
  while (next[from].at(-1) === color && next[to].length < 4) next[to].push(next[from].pop()!)
  return next
}

export const countColors = (tubes: readonly Tube[]) => {
  const counts: Record<number, number> = {}
  for (const color of tubes.flat()) counts[color] = (counts[color] ?? 0) + 1
  return counts
}

export const sortedByRule = (tubes: readonly Tube[]) =>
  tubes.every((tube) => tube.length === 0 || (tube.length === 4 && new Set(tube).size === 1))

/** 工夫のない総当たりで、クリアできるかを調べる。色の少ない盤面だけに使う */
export function solvableByRule(start: readonly Tube[]) {
  const seen = new Set<string>()
  const queue = [start]
  for (const tubes of queue) {
    if (sortedByRule(tubes)) return true
    for (let from = 0; from < tubes.length; from++) {
      for (let to = 0; to < tubes.length; to++) {
        let next
        try { next = pourByRule(tubes, { from, to }) } catch { continue }
        const key = JSON.stringify([...next].sort())
        if (!seen.has(key)) { seen.add(key); queue.push(next) }
      }
    }
  }
  return false
}
