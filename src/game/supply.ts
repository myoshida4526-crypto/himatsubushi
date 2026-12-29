/**
 * 問題を1つずつ渡す関数を作る。渡した後、遊んでいる間に同じ難易度の次の問題を用意しておく。
 * 操作を妨げないよう、画面とは別の処理(Web Worker)で作る。使えなければ画面側で作る。
 */
export function createSupply<L extends string, P>(
  startWorker: () => Worker, createHere: (level: L) => P | Promise<P>,
): (level: L) => Promise<P> {
  const stock = new Map<L, Promise<P>>()

  const make = (level: L) => new Promise<P>((resolve, reject) => {
    const worker = startWorker()
    const finish = (puzzle?: P) => {
      worker.terminate()
      if (puzzle) resolve(puzzle)
      else reject(new Error('問題を作れませんでした'))
    }
    worker.onmessage = ({ data }) => finish(data)
    worker.onerror = () => finish()
    worker.postMessage(level)
  }).catch(() => createHere(level))

  return async (level) => {
    const ready = stock.get(level) ?? make(level)
    stock.delete(level)
    const puzzle = await ready
    const next = make(level)
    next.catch(() => stock.delete(level))
    stock.set(level, next)
    return puzzle
  }
}
