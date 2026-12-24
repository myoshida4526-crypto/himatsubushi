/** 盤面は左上から右へ並べた1次元の配列で表し、空欄は0とする */
export const SIZES = [4, 6, 9] as const
export type Size = (typeof SIZES)[number]

const BOXES = { 4: { rows: 2, cols: 2 }, 6: { rows: 2, cols: 3 }, 9: { rows: 3, cols: 3 } } as const

/** 1ブロックの行数と列数 */
export const boxOf = (size: Size) => BOXES[size]

export const rowOf = (size: Size, cell: number) => Math.floor(cell / size)
export const colOf = (size: Size, cell: number) => cell % size
export const boxIndexOf = (size: Size, cell: number) => {
  const { rows, cols } = BOXES[size]
  return Math.floor(rowOf(size, cell) / rows) * rows + Math.floor(colOf(size, cell) / cols)
}

/** 2つのマスが同じ行・列・ブロックにあるか */
export const related = (size: Size, a: number, b: number) =>
  rowOf(size, a) === rowOf(size, b) || colOf(size, a) === colOf(size, b) || boxIndexOf(size, a) === boxIndexOf(size, b)

const buildUnits = (size: Size) => {
  const cells = Array.from({ length: size * size }, (_, i) => i)
  return [rowOf, colOf, boxIndexOf].flatMap((group) =>
    Array.from({ length: size }, (_, i) => cells.filter((cell) => group(size, cell) === i)))
}
const UNITS = { 4: buildUnits(4), 6: buildUnits(6), 9: buildUnits(9) }

/** 同じ数字を2度使えないマスの組。行、列、ブロックの順に size 組ずつ並ぶ */
export const unitsOf = (size: Size): readonly number[][] => UNITS[size]

/** 行・列・ブロックのどれかで数字が重複しているマス */
export function conflicts(size: Size, values: readonly number[]): Set<number> {
  const found = new Set<number>()
  for (const unit of UNITS[size]) {
    for (const a of unit) {
      if (values[a] && unit.some((b) => b !== a && values[b] === values[a])) found.add(a)
    }
  }
  return found
}

/** 必要な個数(size 個)が重複なく置かれた数字 */
export function completedDigits(size: Size, values: readonly number[]): Set<number> {
  const clash = conflicts(size, values)
  const counts = Array<number>(size + 1).fill(0)
  values.forEach((digit, cell) => { if (!clash.has(cell)) counts[digit]++ })
  return new Set(counts.flatMap((count, digit) => (digit && count === size ? [digit] : [])))
}
