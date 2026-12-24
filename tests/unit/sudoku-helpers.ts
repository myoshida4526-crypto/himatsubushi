/** 再現できる乱数(mulberry32) */
export function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** アプリの解法とは別に、規則だけから書いた総当たり。解を最大2つ返す */
export function bruteForce(size: number, givens: number[]): number[][] {
  const boxCols = size === 4 ? 2 : 3
  const boxRows = size === 9 ? 3 : 2
  const grid = [...givens]
  const found: number[][] = []
  const allowed = (cell: number, digit: number) => {
    const row = Math.floor(cell / size)
    const col = cell % size
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const related = r === row || c === col
          || (Math.floor(r / boxRows) === Math.floor(row / boxRows) && Math.floor(c / boxCols) === Math.floor(col / boxCols))
        if (related && r * size + c !== cell && grid[r * size + c] === digit) return false
      }
    }
    return true
  }
  const search = () => {
    let best: { cell: number; digits: number[] } | undefined
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell]) continue
      const digits = []
      for (let d = 1; d <= size; d++) if (allowed(cell, d)) digits.push(d)
      if (!best || digits.length < best.digits.length) best = { cell, digits }
    }
    if (!best) return void found.push([...grid])
    for (const d of best.digits) {
      if (found.length >= 2) break
      grid[best.cell] = d
      search()
    }
    grid[best.cell] = 0
  }
  search()
  return found
}
