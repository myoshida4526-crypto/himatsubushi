// ウォーターソートパズルを大量に作り、クリアできること・難易度・重複・所要時間を調べる。
// 使い方: npm run water:verify -- 1難易度あたりの問題数 [難易度]
import { createPuzzle, easeOf, LEVELS, RULES, type Level } from '../src/games/water/generator.ts'
import { advise, newGame, pour } from '../src/games/water/state.ts'
import { countColors, pourByRule, sortedByRule } from '../tests/unit/water-helpers.ts'

const total = Number(process.argv[2] ?? 100)
const levels = process.argv[3] ? [process.argv[3] as Level] : LEVELS
if (!Number.isInteger(total) || total < 1) throw new Error('問題数は1以上の整数で指定してください')
if (!levels.every((level) => LEVELS.includes(level))) throw new Error(`難易度は ${LEVELS.join('・')} から指定してください`)
let failures = 0

const summary = (values: number[]) => {
  values.sort((a, b) => a - b)
  const at = (rate: number) => +values[Math.min(values.length - 1, Math.floor(values.length * rate))].toFixed(2)
  return [0, 0.5, 0.9, 1].map(at).join(' / ')
}
for (const level of levels) {
  const [min, max] = RULES[level].colors
  const seen = new Set<string>()
  const made: number[] = [], hints: number[] = [], moves: number[] = [], eases: number[] = []
  const byColor = new Map<number, number[]>()
  let bad = 0
  for (let n = 0; n < total; n++) {
    let started = performance.now()
    const start = createPuzzle(level)
    const spent = performance.now() - started
    made.push(spent)
    const amounts = JSON.stringify(countColors(start))
    const colors = Object.values(countColors(start))
    byColor.set(colors.length, [...(byColor.get(colors.length) ?? []), spent])
    let valid = colors.length >= min && colors.length <= max && colors.every((amount) => amount === 4)
      && start.length === colors.length + 2 && start.filter((tube) => !tube.length).length === 2 && !sortedByRule(start)
    // ヒントだけに従い、アプリとは別に書いた規則で注いで、クリアできることと量が変わらないことを確かめる
    let state = newGame(start)
    let count = 0
    try {
      for (; !sortedByRule(state.tubes) && count < 200; count++) {
        started = performance.now()
        const advice = advise(state)
        hints.push(performance.now() - started)
        if (advice.kind === 'stuck') break
        const expected = pourByRule(state.tubes, advice)
        state = pour(state, advice)
        if (JSON.stringify(state.tubes) !== JSON.stringify(expected)) valid = false
        if (JSON.stringify(countColors(expected)) !== amounts) valid = false
      }
    } catch { valid = false }
    if (!valid || !sortedByRule(state.tubes)) bad++
    moves.push(count)
    eases.push(easeOf(start, Math.random, 100))
    seen.add(JSON.stringify([...start].sort()))
  }
  failures += bad
  console.log(`${level}: ${total}問 不適合${bad} 同一問題${total - seen.size}`)
  console.log(`  (最小 / 中央 / 90% / 最大) ヒントでの移動回数 ${summary(moves)} | 先を読まずにクリアできる割合 ${summary(eases)}`)
  console.log(`  作成時間ms ${summary(made)} | ヒントms ${summary(hints)}`)
  for (const [colors, times] of [...byColor].sort(([a], [b]) => a - b)) console.log(`  ${colors}色 ${times.length}問 作成時間ms ${summary(times)}`)
}
console.log(failures ? `不適合が${failures}問ありました` : 'すべての問題がクリア可能で、難易度の基準を満たしました')
process.exitCode = failures ? 1 : 0
