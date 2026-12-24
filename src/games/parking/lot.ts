export const KINDS = ['sedan', 'kei', 'van', 'truck', 'bus'] as const
export type Kind = (typeof KINDS)[number]

export type Car = {
  /** 横向きの車は行、縦向きの車は列。動いても変わらない */
  line: number
  length: number
  vertical: boolean
  kind: Kind
  color: string
  /** 横向きは左、縦向きは上を向くか。見た目だけの違い */
  flipped: boolean
}

/** 駐車場。cars の先頭が赤い車で、出口はその行の右端にある */
export type Lot = { size: number; cars: readonly Car[] }

/** positions は、横向きの車では左端の列、縦向きの車では上端の行 */
export type Positions = readonly number[]

const cellAt = (size: number, car: Car, along: number) =>
  car.vertical ? along * size + car.line : car.line * size + along

/** 車が占めるマス(左上から右へ数えた番号) */
export const cellsOf = ({ size, cars }: Lot, positions: Positions, index: number) =>
  Array.from({ length: cars[index].length }, (_, k) => cellAt(size, cars[index], positions[index] + k))

/** どの車も占めていないマスは0、占めているマスは1 */
export function occupancy(lot: Lot, positions: Positions) {
  const taken = new Uint8Array(lot.size * lot.size)
  for (let i = 0; i < lot.cars.length; i++) {
    const car = lot.cars[i]
    for (let k = 0; k < car.length; k++) taken[cellAt(lot.size, car, positions[i] + k)] = 1
  }
  return taken
}

/** 他の車と壁にぶつからずに動ける範囲(両端を含む) */
export function rangeOf(lot: Lot, positions: Positions, index: number, taken = occupancy(lot, positions)): [number, number] {
  const car = lot.cars[index]
  let from = positions[index]
  let to = from
  while (from > 0 && !taken[cellAt(lot.size, car, from - 1)]) from--
  while (to + car.length < lot.size && !taken[cellAt(lot.size, car, to + car.length)]) to++
  return [from, to]
}

/** 赤い車が出口に着いたか */
export const isEscaped = ({ size, cars }: Lot, positions: Positions) => positions[0] === size - cars[0].length
