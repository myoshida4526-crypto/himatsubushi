import type { GameId } from '../games.ts'
import type { Progress, Store } from './store.ts'

// IndexedDBへの書き込みは、画面が閉じられると途中で捨てられることがある。
// そのため閉じる瞬間の状態を、すぐに書き終わるlocalStorageへ控え、次に開いたとき取り込む。
const keyOf = (gameId: GameId) => `himatsubushi:stash:${gameId}`

type Stash = { puzzleId: string; progress: Progress<unknown> }

export function writeStash(gameId: GameId, stash: Stash) {
  try {
    localStorage.setItem(keyOf(gameId), JSON.stringify(stash))
  } catch {
    // 控えられなくても、通常の保存は続いている。
  }
}

export function clearStash(gameId: GameId) {
  try {
    localStorage.removeItem(keyOf(gameId))
  } catch {
    // 残っていても、次の取り込み時に問題のIDで照合される。
  }
}

/** 控えがあれば保存先へ取り込む。同じ控えを何度取り込んでも結果は変わらない */
export async function recoverStash(store: Store, gameId: GameId) {
  let stash: Stash | null = null
  try {
    stash = JSON.parse(localStorage.getItem(keyOf(gameId)) ?? 'null')
  } catch {
    // 読めない控えは使わない。
  }
  if (stash) await store.save(gameId, stash.puzzleId, stash.progress)
  clearStash(gameId)
}
