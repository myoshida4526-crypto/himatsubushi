import { shuffle } from '../../game/shuffle.ts'
import { solve, usefulPours } from './solver.ts'
import { CAPACITY, isComplete, isSorted, move, pourable, type Tube } from './tubes.ts'

export const LEVELS = ['easy', 'normal', 'hard'] as const
export type Level = (typeof LEVELS)[number]

/**
 * 難易度の基準。
 * - colors:色数(最小, 最大)
 * - ease:先を読まずに注いでもクリアできる割合(最小, 最大)。小さいほど行き詰まりやすい
 */
type Rule = { colors: readonly [number, number]; ease: readonly [number, number] }

export const RULES: Record<Level, Rule> = {
  easy: { colors: [3, 4], ease: [0.9, 1] },
  normal: { colors: [5, 7], ease: [0.5, 0.95] },
  hard: { colors: [8, 10], ease: [0.2, 0.6] },
}

const EMPTY_TUBES = 2
/** 使える色の種類 */
export const COLOR_COUNT = 10
const TRIALS = 50
const MAX_ATTEMPTS = 5000

/** 先を読まない遊び方を1回まねる。8割は同じ色に重ね、残りは無作為に注ぐ */
function playCasually(start: readonly Tube[], random: () => number) {
  let tubes = start
  for (let n = 0; n < 200; n++) {
    if (isSorted(tubes)) return true
    const pours = usefulPours(tubes)
    if (!pours.length) return false
    const merging = pours.filter(({ to }) => tubes[to].length)
    const choices = merging.length && random() < 0.8 ? merging : pours
    const pour = choices[Math.floor(random() * choices.length)]
    tubes = move(tubes, pour, pourable(tubes, pour))
  }
  return false
}

/** 先を読まずに注いでもクリアできる割合 */
export function easeOf(tubes: readonly Tube[], random: () => number, trials = TRIALS) {
  let cleared = 0
  for (let n = 0; n < trials; n++) if (playCasually(tubes, random)) cleared++
  return cleared / trials
}

/** 色を無作為に配り、必ずクリアできて、難易度の基準に合うものを問題にする */
export function createPuzzle(level: Level, random: () => number = Math.random): Tube[] {
  const { colors: [min, max], ease: [low, high] } = RULES[level]
  const count = min + Math.floor(random() * (max - min + 1))
  const colors = shuffle(Array.from({ length: COLOR_COUNT }, (_, i) => i + 1), random).slice(0, count)
  for (let n = 0; n < MAX_ATTEMPTS; n++) {
    const units = shuffle(colors.flatMap((color) => Array<number>(CAPACITY).fill(color)), random)
    const tubes: Tube[] = colors.map((_, i) => units.slice(i * CAPACITY, (i + 1) * CAPACITY))
    if (tubes.some(isComplete)) continue
    for (let i = 0; i < EMPTY_TUBES; i++) tubes.push([])
    // 基準から大きく外れるものは、少ない試行で早めに除く。
    if (easeOf(tubes, random, 10) < low / 2) continue
    const ease = easeOf(tubes, random)
    if (ease >= low && ease <= high && typeof solve(tubes) !== 'string') return tubes
  }
  throw new Error('問題を作れませんでした')
}
