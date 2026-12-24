// 駐車場脱出パズルを大量に作り、脱出できること・難易度・重複・所要時間を調べる。
// 使い方: npm run parking:verify -- 1難易度あたりの問題数 [難易度]
import { createPuzzle, LEVELS, RULES, type Level } from '../src/games/parking/generator.ts'
import { isEscaped, rangeOf } from '../src/games/parking/lot.ts'
import { nextMove } from '../src/games/parking/solver.ts'
import { shortestEscape } from '../tests/unit/parking-helpers.ts'

const total = Number(process.argv[2] ?? 100)
const levels = process.argv[3] ? [process.argv[3] as Level] : LEVELS
if (!Number.isInteger(total) || total < 1) throw new Error('問題数は1以上の整数で指定してください')
if (!levels.every((level) => LEVELS.includes(level))) throw new Error(`難易度は ${LEVELS.join('・')} から指定してください`)
let failures = 0

const summary = (values: number[]) => {
  values.sort((a, b) => a - b)
  return `${+values[0].toFixed(1)} / ${+values[Math.floor(total / 2)].toFixed(1)} / ${+values.at(-1)!.toFixed(1)}`
}
for (const level of levels) {
  const { size, cars, moves: [min, max] } = RULES[level]
  const seen = new Set<string>()
  const made: number[] = [], hints: number[] = [], moves: number[] = [], used: number[] = [], counts: number[] = []
  let bad = 0
  for (let n = 0; n < total; n++) {
    let started = performance.now()
    const { lot, positions: start } = await createPuzzle(level)
    made.push(performance.now() - started)
    // 独立した探索で最短回数を数え、ヒントに従うとその回数で脱出できることを確かめる
    const shortest = shortestEscape(lot, start) ?? -1
    let positions = start
    const touched = new Set<number>()
    let valid = true
    for (let left = shortest; left > 0 && valid; left--) {
      started = performance.now()
      const move = nextMove(lot, positions)
      hints.push(performance.now() - started)
      if (!move) { valid = false; break }
      const [from, to] = rangeOf(lot, positions, move.car)
      valid = move.to >= from && move.to <= to
      positions = positions.with(move.car, move.to)
      touched.add(move.car)
    }
    const fits = lot.size === size && lot.cars.length >= cars[0] && lot.cars.length <= cars[1]
    if (!valid || !fits || shortest < min || shortest > max || !isEscaped(lot, positions)) bad++
    moves.push(shortest); used.push(touched.size); counts.push(lot.cars.length)
    seen.add(JSON.stringify([lot.cars.map((c) => [c.line, c.length, c.vertical]), start]))
  }
  failures += bad
  const slowest = hints.reduce((a, b) => Math.max(a, b), 0)
  console.log(`${level}: ${total}問 不適合${bad} 同一問題${total - seen.size}`)
  console.log(`  (最小 / 中央 / 最大) 車の台数 ${summary(counts)} | 最短の移動回数 ${summary(moves)} | 動かす車 ${summary(used)}`)
  console.log(`  作成時間ms ${summary(made)} | ヒントの最長ms ${slowest.toFixed(1)}`)
}
console.log(failures ? `不適合が${failures}問ありました` : 'すべての問題が脱出可能で、難易度の基準を満たしました')
process.exitCode = failures ? 1 : 0
