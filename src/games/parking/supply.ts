import { createPuzzle, type Level, type Puzzle } from './generator.ts'

/** 難易度ごとに、先に用意しておいた次の問題 */
const stock = new Map<Level, Promise<Puzzle>>()

/** スライド操作を妨げないよう、画面とは別の処理(Web Worker)で作る。使えなければ画面側で作る */
const make = (level: Level) => new Promise<Puzzle>((resolve, reject) => {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  const finish = (puzzle?: Puzzle) => {
    worker.terminate()
    if (puzzle) resolve(puzzle)
    else reject(new Error('問題を作れませんでした'))
  }
  worker.onmessage = ({ data }) => finish(data)
  worker.onerror = () => finish()
  worker.postMessage(level)
}).catch(() => createPuzzle(level))

/** 問題を1つ渡し、遊んでいる間に同じ難易度の次の問題を用意する */
export async function nextPuzzle(level: Level): Promise<Puzzle> {
  const ready = stock.get(level) ?? make(level)
  stock.delete(level)
  const puzzle = await ready
  const next = make(level)
  next.catch(() => stock.delete(level))
  stock.set(level, next)
  return puzzle
}
