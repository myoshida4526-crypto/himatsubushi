// 数独を大量に作り、唯一解・難易度・重複・所要時間を調べる。使い方: npm run sudoku:verify -- 1種類あたりの問題数
import { SIZES } from '../src/games/sudoku/board.ts'
import { createPuzzle, LEVELS, meetsLevel, RULES } from '../src/games/sudoku/generator.ts'
import { solveWith } from '../src/games/sudoku/solver.ts'
import { bruteForce } from '../tests/unit/sudoku-helpers.ts'

const total = Number(process.argv[2] ?? 1000)
if (!Number.isInteger(total) || total < 1) throw new Error('問題数は1以上の整数で指定してください')
let failures = 0

const rows = SIZES.flatMap((size) => LEVELS.map((level) => {
  const seen = new Set<string>()
  const times: number[] = []
  const clues: number[] = []
  let bad = 0
  let needsCell = 0
  for (let n = 0; n < total; n++) {
    const started = performance.now()
    const { givens, solution } = createPuzzle(size, level)
    times.push(performance.now() - started)
    clues.push(givens.filter(Boolean).length)
    const answers = bruteForce(size, givens)
    if (answers.length !== 1 || answers[0].join() !== solution.join() || !meetsLevel(size, level, givens)) bad++
    if (!solveWith(size, givens, 'line').solved) needsCell++
    seen.add(givens.join())
  }
  failures += bad
  times.sort((a, b) => a - b)
  const mean = clues.reduce((a, b) => a + b, 0) / total
  return {
    種類: `${size}×${size} ${level}`, 問題数: total, 不適合: bad, 同一問題: total - seen.size,
    '最初の数字(基準)': RULES[size][level].clues.join('〜'),
    '最初の数字(実際)': `${clues.reduce((a, b) => Math.min(a, b))}〜${clues.reduce((a, b) => Math.max(a, b))} 平均${mean.toFixed(1)}`,
    '1マスの数字を絞る解き方が必要(%)': Math.round((needsCell / total) * 100),
    '中央値(ms)': Number(times[Math.floor(total / 2)].toFixed(1)), '最長(ms)': Number(times.at(-1)!.toFixed(1)),
  }
}))
console.table(rows)
console.log(failures ? `不適合が${failures}問ありました` : 'すべての問題が唯一解で、難易度の基準を満たしました')
process.exitCode = failures ? 1 : 0
