import { boxIndexOf, colOf, conflicts, rowOf, unitsOf, type Size } from './board.ts'

/**
 * 解き方の段階。後のものは前のものを含む。いずれも当て推量や、候補の組合せを考える解法は使わない。
 * - box:ブロックを見て、その数字を置ける場所が1つだけのマスを埋める
 * - line:行・列でも、同じように置ける場所を探す
 * - cell:1つのマスを見て、入る数字が1つだけのマスも埋める
 */
export type Method = 'box' | 'line' | 'cell'

const digitOf = (bit: number) => 32 - Math.clz32(bit) // bit 0 が数字1
const single = (mask: number) => mask !== 0 && (mask & (mask - 1)) === 0

/** 行・列・ブロックごとに使用済みの数字を、ビットの集まりで持つ */
class Used {
  readonly size: Size
  readonly all: number
  #rows: number[]
  #cols: number[]
  #boxes: number[]

  constructor(size: Size, values: readonly number[]) {
    this.size = size
    this.all = (1 << size) - 1
    this.#rows = Array<number>(size).fill(0)
    this.#cols = Array<number>(size).fill(0)
    this.#boxes = Array<number>(size).fill(0)
    values.forEach((digit, cell) => { if (digit) this.flip(cell, 1 << (digit - 1)) })
  }

  flip(cell: number, bit: number) {
    this.#rows[rowOf(this.size, cell)] ^= bit
    this.#cols[colOf(this.size, cell)] ^= bit
    this.#boxes[boxIndexOf(this.size, cell)] ^= bit
  }

  candidates(cell: number) {
    return this.all & ~(this.#rows[rowOf(this.size, cell)] | this.#cols[colOf(this.size, cell)]
      | this.#boxes[boxIndexOf(this.size, cell)])
  }
}

/** 基本的な解き方だけで進めるところまで進める。solved なら、解はそれ1つに限られる */
export function solveWith(size: Size, givens: readonly number[], method: Method) {
  const values = [...givens]
  if (conflicts(size, values).size) return { solved: false, values }
  const used = new Used(size, values)
  const units = method === 'box' ? unitsOf(size).slice(size * 2) : unitsOf(size)
  const put = (cell: number, bit: number) => {
    values[cell] = digitOf(bit)
    used.flip(cell, bit)
  }
  let progress = true
  while (progress) {
    progress = false
    for (const unit of units) {
      let once = 0
      let twice = 0
      for (const cell of unit) {
        if (values[cell]) continue
        const mask = used.candidates(cell)
        twice |= once & mask
        once |= mask
      }
      for (let rest = once & ~twice; rest; rest &= rest - 1) {
        const bit = rest & -rest
        const cell = unit.find((c) => !values[c] && used.candidates(c) & bit)
        if (cell === undefined) return { solved: false, values } // 同じマスに2つの数字が必要=矛盾
        put(cell, bit)
        progress = true
      }
    }
    if (method === 'cell') {
      for (let cell = 0; cell < values.length; cell++) {
        const mask = values[cell] ? 0 : used.candidates(cell)
        if (single(mask)) { put(cell, mask); progress = true }
      }
    }
  }
  return { solved: values.every(Boolean), values }
}

/** 空欄を候補の少ない順に埋めて解を探す。order は数字を試す順番 */
function search(size: Size, givens: readonly number[], limit: number, order: () => number[]) {
  const values = [...givens]
  const solutions: number[][] = []
  if (conflicts(size, values).size) return solutions
  const used = new Used(size, values)
  const step = () => {
    let best = -1
    let bestMask = 0
    let bestCount = Infinity
    for (let cell = 0; cell < values.length && bestCount > 1; cell++) {
      if (values[cell]) continue
      const mask = used.candidates(cell)
      let count = 0
      for (let m = mask; m; m &= m - 1) count++
      if (count < bestCount) { best = cell; bestMask = mask; bestCount = count }
    }
    if (best < 0) return void solutions.push([...values])
    for (const digit of order()) {
      const bit = 1 << (digit - 1)
      if (!(bestMask & bit)) continue
      values[best] = digit
      used.flip(best, bit)
      step()
      used.flip(best, bit)
      values[best] = 0
      if (solutions.length >= limit) return
    }
  }
  step()
  return solutions
}

const digits = (size: Size) => Array.from({ length: size }, (_, i) => i + 1)

/** 解の個数。limit 個見つけた時点で打ち切る */
export function countSolutions(size: Size, givens: readonly number[], limit = 2) {
  const order = digits(size)
  return search(size, givens, limit, () => order).length
}

/** すべて埋まった正しい盤面を1つ、無作為に作る */
export const randomSolution = (size: Size, random: () => number) =>
  search(size, Array<number>(size * size).fill(0), 1, () => shuffle(digits(size), random))[0]

export function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}
