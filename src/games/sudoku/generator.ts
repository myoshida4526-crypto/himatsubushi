import type { Size } from './board.ts'
import { shuffle } from '../../game/shuffle.ts'
import { countSolutions, randomSolution, solveWith, type Method } from './solver.ts'

export const LEVELS = ['easy', 'normal', 'hard'] as const
export type Level = (typeof LEVELS)[number]

/**
 * 難易度の基準。
 * - clues:最初から入っている数字の数(最小, 最大)
 * - method:この解き方までで必ず解き切れる
 * - beyond:この解き方だけでは解けない(難しさの下限)
 */
type Rule = { clues: readonly [number, number]; method: Method; beyond?: Method }

export const RULES: Record<Size, Record<Level, Rule>> = {
  4: {
    easy: { clues: [9, 10], method: 'box' },
    normal: { clues: [7, 8], method: 'box' },
    hard: { clues: [5, 6], method: 'line' },
  },
  6: {
    easy: { clues: [20, 22], method: 'box' },
    normal: { clues: [15, 17], method: 'line' },
    hard: { clues: [11, 13], method: 'line' },
  },
  9: {
    easy: { clues: [50, 55], method: 'box' },
    normal: { clues: [32, 36], method: 'line' },
    hard: { clues: [26, 30], method: 'cell', beyond: 'box' },
  },
}

export type Puzzle = { givens: number[]; solution: number[] }

/** 数字の数と必要な解き方が、難易度の基準に合うか */
export function meetsLevel(size: Size, level: Level, givens: readonly number[]) {
  const { clues: [min, max], method, beyond } = RULES[size][level]
  const count = givens.filter(Boolean).length
  return count >= min && count <= max
    && solveWith(size, givens, method).solved
    && !(beyond && solveWith(size, givens, beyond).solved)
}

const MAX_ATTEMPTS = 200

/** 完成した盤面から、基準の解き方で解ける範囲で数字を減らして問題を作る */
export function createPuzzle(size: Size, level: Level, random: () => number = Math.random): Puzzle {
  const { clues: [min, max], method } = RULES[size][level]
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const solution = randomSolution(size, random)
    const givens = [...solution]
    const target = min + Math.floor(random() * (max - min + 1))
    let count = givens.length
    for (const cell of shuffle(givens.map((_, i) => i), random)) {
      if (count <= target) break
      givens[cell] = 0
      if (solveWith(size, givens, method).solved) count--
      else givens[cell] = solution[cell]
    }
    // 基本的な解き方だけで解き切れれば解は1つに限られるが、別の方法でも数えて確かめる。
    if (meetsLevel(size, level, givens) && countSolutions(size, givens) === 1) return { givens, solution }
  }
  throw new Error('問題を作れませんでした')
}
