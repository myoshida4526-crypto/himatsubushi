import type { GameId } from '../games.ts'
import type { Epoch, Progress, Session, Store } from './store.ts'

// IndexedDBへの書き込みは、画面が閉じられると途中で捨てられたり、空き容量の不足で失敗したりする。
// そのため、閉じる瞬間と保存に失敗したときの状態をlocalStorageへ控え、次に開いたとき取り込む。
export const STASH_PREFIX = 'himatsubushi:stash:'
const keyOf = (gameId: GameId) => `${STASH_PREFIX}${gameId}`

type Stash = {
  puzzleId: string
  /** 復元・初期化の前の控えを見分ける番号。番号がなかった版の控えには付いていない */
  epoch?: Epoch
  progress: Progress<unknown>
  /** 問題の開始自体をまだ保存できていないときの、開始時の内容 */
  unstarted?: Session<unknown>
}

export function writeStash(gameId: GameId, stash: Stash) {
  try {
    localStorage.setItem(keyOf(gameId), JSON.stringify(stash))
  } catch {
    // 控えられなくても、通常の保存は続いている。
  }
}

function readStash(gameId: GameId): Stash | null {
  try {
    return JSON.parse(localStorage.getItem(keyOf(gameId)) ?? 'null')
  } catch {
    return null
  }
}

export function clearStash(gameId: GameId) {
  try {
    localStorage.removeItem(keyOf(gameId))
  } catch {
    // 残っていても、次の取り込み時に問題のIDで照合される。
  }
}

/** まだ保存していない途中経過やクリアが控えに残っているか */
export const hasStash = (gameId: GameId) => readStash(gameId) !== null

/** まだ記録していないクリアが控えに残っているか */
export const hasStashedClear = (gameId: GameId) => readStash(gameId)?.progress.cleared === true

/**
 * 控えがあれば保存先へ取り込む。同じ控えを何度取り込んでも結果は変わらない。
 * 取り込みに失敗したときは例外を投げ、控えを残す。
 */
export async function recoverStash(store: Store, gameId: GameId) {
  const stash = readStash(gameId)
  if (stash) {
    const { epoch = 0 } = stash
    if (stash.unstarted && (await store.session(gameId))?.puzzleId !== stash.puzzleId) {
      await store.start(stash.unstarted, epoch)
    }
    await store.save(gameId, stash.puzzleId, stash.progress, epoch)
  }
  clearStash(gameId)
}
