import { shuffle } from '../../game/shuffle.ts'
import { cellsOf, type Car, type Lot, type Positions } from './lot.ts'
import { explore } from './solver.ts'

export const LEVELS = ['easy', 'normal', 'hard'] as const
export type Level = (typeof LEVELS)[number]

/** 難易度の基準。cars は赤い車を含む台数、moves は脱出までの最短の移動回数(最小, 最大)、long は3マスの車の割合 */
type Rule = { size: number; long: number; cars: readonly [number, number]; moves: readonly [number, number] }

export const RULES: Record<Level, Rule> = {
  easy: { size: 5, long: 0.3, cars: [4, 6], moves: [3, 5] },
  normal: { size: 6, long: 0.35, cars: [6, 8], moves: [6, 8] },
  hard: { size: 6, long: 0.45, cars: [9, 11], moves: [9, 13] },
}

export type Puzzle = { lot: Lot; positions: Positions; moves: number }

export const COLORS = ['blue', 'green', 'yellow', 'white', 'silver', 'teal', 'purple', 'navy', 'brown', 'lime']
const EXIT_ROW = 2
/** 行き着ける配置がこれより多い駐車場は使わない。スマートフォンでもヒントをすぐ出せるようにする */
export const MAX_STATES = 3000
const MAX_ATTEMPTS = 20_000

const between = ([min, max]: readonly [number, number], random: () => number) =>
  min + Math.floor(random() * (max - min + 1))
const pick = <T>(items: readonly T[], random: () => number) => items[Math.floor(random() * items.length)]

/** 赤い車を置いた駐車場に、重ならないよう無作為に車を並べる */
function randomLot(size: number, count: number, long: number, random: () => number) {
  const colors = shuffle([...COLORS], random)
  const cars: Car[] = [{ line: EXIT_ROW, length: 2, vertical: false, kind: 'sedan', color: 'red', flipped: false }]
  const positions = [Math.floor(random() * (size - 2))]
  const taken = new Set(cellsOf({ size, cars }, positions, 0))
  for (let tries = 0; cars.length < count && tries < 200; tries++) {
    const length = random() < long ? 3 : 2
    const vertical = random() < 0.5
    const line = Math.floor(random() * size)
    if (!vertical && line === EXIT_ROW) continue // 同じ行の横向きの車は、赤い車をふさぎ続ける
    const car: Car = {
      line, length, vertical, flipped: random() < 0.5,
      kind: pick(length === 3 ? ['truck', 'bus'] as const : ['sedan', 'kei', 'van'] as const, random),
      color: colors[cars.length % colors.length],
    }
    const position = Math.floor(random() * (size - length + 1))
    const cells = cellsOf({ size, cars: [car] }, [position], 0)
    if (cells.some((cell) => taken.has(cell))) continue
    for (const cell of cells) taken.add(cell)
    cars.push(car)
    positions.push(position)
  }
  return cars.length === count ? { lot: { size, cars }, positions } : undefined
}

/** 並べた駐車場から行き着ける全配置を調べ、脱出までの回数が基準に合う配置を1つ選ぶ */
function attempt(level: Level, random: () => number): Puzzle | undefined {
  const { size, long, cars, moves: [min, max] } = RULES[level]
  const made = randomLot(size, between(cars, random), long, random)
  const nodes = made && explore(made.lot, made.positions, MAX_STATES)
  if (!nodes) return undefined
  // 回数の少ない配置ほど多いので、先に回数を選んでから配置を選び、偏りを抑える。
  const distances = [...new Set(nodes.map((node) => node.distance))].filter((d) => d >= min && d <= max)
  if (!distances.length) return undefined
  const distance = pick(distances, random)
  const { positions } = pick(nodes.filter((node) => node.distance === distance), random)
  return { lot: made.lot, positions, moves: distance }
}

/** 作れるまで繰り返す。長引いても画面が固まらないよう、ときどき他の処理に譲る */
export async function createPuzzle(level: Level, random: () => number = Math.random): Promise<Puzzle> {
  let since = performance.now()
  for (let n = 0; n < MAX_ATTEMPTS; n++) {
    const puzzle = attempt(level, random)
    if (puzzle) return puzzle
    if (performance.now() - since > 30) {
      await new Promise((done) => setTimeout(done))
      since = performance.now()
    }
  }
  throw new Error('問題を作れませんでした')
}
