import type { Lot } from '../../src/games/parking/lot.ts'

/**
 * アプリの探索とは別に、規則だけから書いた幅優先探索。駐車場を文字の並びで表し、車を1マスずつ滑らせる。
 * 赤い車(A)が右端に着くまでの最短の移動回数を返す。脱出できなければ undefined。
 */
export function shortestEscape({ size, cars }: Lot, positions: readonly number[]): number | undefined {
  const empty = '.'
  const start = Array<string>(size * size).fill(empty)
  cars.forEach((car, i) => {
    for (let k = 0; k < car.length; k++) {
      const row = car.vertical ? positions[i] + k : car.line
      const col = car.vertical ? car.line : positions[i] + k
      if (row < 0 || col < 0 || row >= size || col >= size) throw new Error('盤面の外に車がある')
      if (start[row * size + col] !== empty) throw new Error('車が重なっている')
      start[row * size + col] = String.fromCharCode(65 + i)
    }
  })
  const exit = cars[0].line * size + size - 1
  const seen = new Set([start.join('')])
  let current = [...seen]
  for (let moves = 0; current.length; moves++) {
    if (current.some((s) => s[exit] === 'A')) return moves
    const next: string[] = []
    for (const s of current) {
      cars.forEach((car, i) => {
        const name = String.fromCharCode(65 + i)
        const step = car.vertical ? size : 1
        for (const dir of [-step, step]) {
          let grid = s
          for (;;) {
            const cells = [...grid].flatMap((c, at) => (c === name ? [at] : []))
            const head = (dir > 0 ? cells.at(-1)! : cells[0]) + dir
            const inside = head >= 0 && head < size * size
              && (car.vertical || Math.floor(head / size) === car.line)
            if (!inside || grid[head] !== empty) break
            const tail = dir > 0 ? cells[0] : cells.at(-1)!
            grid = [...grid].map((c, at) => (at === head ? name : at === tail ? empty : c)).join('')
            if (!seen.has(grid)) { seen.add(grid); next.push(grid) }
          }
        }
      })
    }
    current = next
  }
  return undefined
}
