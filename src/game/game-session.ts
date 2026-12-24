import { clearStash, writeStash } from '../storage/stash.ts'
import type { Progress, SaveResult, Session, Store } from '../storage/store.ts'
import type { PlayTimer } from './play-timer.ts'

/** 1問分の状態を持ち、操作のたびに順番どおり保存する */
export class GameSession<S> {
  readonly saved: Session<S>
  state: S
  cleared: boolean
  result: SaveResult | undefined
  #store: Store
  #timer: PlayTimer
  #isCleared: (state: S) => boolean
  #onError: (error: unknown) => void
  #requested = false
  #stashed = false
  /** クリアを保存し終えた、または別の問題に置き換わった */
  #done = false
  #running: Promise<void> | undefined

  constructor(
    store: Store, saved: Session<S>, timer: PlayTimer,
    isCleared: (state: S) => boolean, onError: (error: unknown) => void,
  ) {
    this.#store = store
    this.#timer = timer
    this.#isCleared = isCleared
    this.#onError = onError
    this.saved = saved
    this.state = saved.state
    this.cleared = isCleared(saved.state)
  }

  update(state: S): Promise<void> {
    if (this.cleared) return this.flush()
    this.state = state
    this.cleared = this.#isCleared(state)
    if (this.cleared) this.#timer.pause()
    return this.flush()
  }

  /** 今の状態を保存する。保存中なら、終わり次第もう一度保存する */
  async flush(): Promise<void> {
    if (this.#done) return
    this.#requested = true
    return (this.#running ??= this.#run())
  }

  /** 画面が閉じられる直前に呼ぶ。保存が間に合わなくても、次に開いたとき取り戻せる */
  stash() {
    if (this.#done) return
    writeStash(this.saved.gameId, { puzzleId: this.saved.puzzleId, progress: this.#progress() })
    this.#stashed = true
  }

  #progress(): Progress<S> {
    return { state: this.state, playMs: this.#timer.elapsed(), cleared: this.cleared }
  }

  async #run() {
    try {
      while (this.#requested && !this.#done) {
        this.#requested = false
        const progress = this.#progress()
        this.result = await this.#store.save(this.saved.gameId, this.saved.puzzleId, progress)
        this.#done = progress.cleared || this.result.status !== 'saved'
        if (this.#stashed && (this.#done || !this.#requested)) {
          clearStash(this.saved.gameId)
          this.#stashed = false
        }
      }
    } catch (error) {
      this.#onError(error)
    } finally {
      this.#running = undefined
    }
  }
}
