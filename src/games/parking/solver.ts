import { isEscaped, occupancy, rangeOf, type Lot, type Positions } from './lot.ts'

export type Move = { car: number; to: number }
type Node = { positions: Positions; next: number[]; distance: number }

/**
 * 今の配置から行き着ける全配置を調べ、それぞれに脱出までの最短の移動回数を付ける(脱出できなければ Infinity)。
 * 1台を続けて動かす操作は、何マスでも1回と数える。先頭が今の配置。
 * 配置が limit を超えたら、途中でやめて undefined を返す。
 */
export function explore(lot: Lot, start: Positions, limit = Infinity): Node[] | undefined {
  const { size, cars } = lot
  // 配置を1つの整数で表す。車を動かすと、その車の桁だけが変わる。
  const weights = cars.map((_, i) => size ** (cars.length - 1 - i))
  const nodes: Node[] = [{ positions: start, next: [], distance: Infinity }]
  const codes = [start.reduce((code, p, i) => code + p * weights[i], 0)]
  const indexes = new Map([[codes[0], 0]])
  for (let at = 0; at < nodes.length; at++) {
    const { positions, next } = nodes[at]
    const taken = occupancy(lot, positions)
    for (let car = 0; car < cars.length; car++) {
      const [from, until] = rangeOf(lot, positions, car, taken)
      for (let to = from; to <= until; to++) {
        if (to === positions[car]) continue
        const code = codes[at] + (to - positions[car]) * weights[car]
        let index = indexes.get(code)
        if (index === undefined) {
          index = nodes.length
          if (index >= limit) return undefined
          indexes.set(code, index)
          codes.push(code)
          nodes.push({ positions: positions.with(car, to), next: [], distance: Infinity })
        }
        next.push(index)
      }
    }
  }
  // どの移動も逆向きにたどれるため、脱出した配置から広げれば最短の回数が分かる。
  const queue = nodes.filter((node) => isEscaped(lot, node.positions))
  for (const node of queue) node.distance = 0
  for (const node of queue) {
    for (const index of node.next) {
      if (nodes[index].distance !== Infinity) continue
      nodes[index].distance = node.distance + 1
      queue.push(nodes[index])
    }
  }
  return nodes
}

/** 脱出までの最短の移動回数。脱出できなければ undefined */
export function shortestMoves(lot: Lot, positions: Positions) {
  const { distance } = explore(lot, positions)![0]
  return distance === Infinity ? undefined : distance
}

/** 最短で脱出する手順の、次の1回。続けて従えば必ず脱出できる */
export function nextMove(lot: Lot, positions: Positions): Move | undefined {
  const nodes = explore(lot, positions)!
  const [{ next, distance }] = nodes
  if (distance === 0 || distance === Infinity) return undefined
  const { positions: after } = nodes[next.find((index) => nodes[index].distance === distance - 1)!]
  const car = after.findIndex((p, i) => p !== positions[i])
  return { car, to: after[car] }
}
