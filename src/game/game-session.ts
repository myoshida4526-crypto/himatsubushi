import { clearStash, writeStash } from '../storage/stash.ts'
import type { Epoch, Progress, SaveResult, Session, Store } from '../storage/store.ts'
import type { PlayTimer } from './play-timer.ts'

/** 1問分の状態を持ち、操作のたびに順番どおり保存する */
export class GameSession<S> {
  readonly saved: Session<S>
  state: S
  /** クリアしたか、正解を表示して、これ以上進まない */
  cleared: boolean
  result: SaveResult | undefined
  /** 直前の保存に失敗した。flush() で再試行できる */
  failed = false
  /** この問題を読み込んだか作ったときの番号。後から復元・初期化されていたら、この問題は書き込まない */
  epoch: Epoch
  #store: Store
  #timer: PlayTimer
  #isCleared: (state: S) => boolean
  #isRevealed: (state: S) => boolean
  /** 問題の開始を保存済みか */
  #started: boolean
  #requested = false
  #stashed = false
  /** クリアを保存し終えた、別の問題に置き換わった、または記録しないことを利用者が了承した */
  #done = false
  #running: Promise<void> | undefined

  constructor(
    store: Store, saved: Session<S>, timer: PlayTimer, isCleared: (state: S) => boolean, started = true,
    isRevealed: (state: S) => boolean = () => false,
  ) {
    this.#store = store
    this.#timer = timer
    this.#isCleared = isCleared
    this.#isRevealed = isRevealed
    this.#started = started
    this.epoch = store.epoch
    this.saved = saved
    this.state = saved.state
    this.cleared = isCleared(saved.state) || isRevealed(saved.state)
  }

  /** 正解を表示して終えた。クリアには数えない */
  get revealed() {
    return this.#isRevealed(this.state)
  }
  /** クリアしたか正解を表示したが、まだ記録できていない */
  get unsavedClear() {
    return this.cleared && !this.#done
  }
  get playMs() {
    return this.#timer.elapsed()
  }

  update(state: S): Promise<void> {
    if (this.cleared) return this.flush()
    this.state = state
    this.cleared = this.#isCleared(state) || this.revealed
    if (this.cleared) this.#timer.pause()
    return this.flush()
  }

  /** 今の状態を保存する。保存中なら、終わり次第もう一度保存する。成否は failed で確かめる */
  async flush(): Promise<void> {
    if (this.#done) return
    this.#requested = true
    return (this.#running ??= this.#run())
  }

  /** 画面が閉じられる直前と保存に失敗したときに控える。次に開いたとき取り戻せる */
  stash() {
    if (this.#done) return
    writeStash(this.saved.gameId, {
      puzzleId: this.saved.puzzleId,
      epoch: this.epoch,
      progress: this.#progress(),
      ...(this.#started ? {} : { unstarted: this.saved }),
    })
    this.#stashed = true
  }

  /** 記録を残さないことを利用者が了承したときに呼ぶ */
  abandon() {
    this.#done = true
    clearStash(this.saved.gameId)
  }

  #progress(): Progress<S> {
    return { state: this.state, playMs: this.playMs, cleared: this.cleared, ...(this.revealed ? { revealed: true } : {}) }
  }

  async #run() {
    try {
      while (this.#requested && !this.#done) {
        this.#requested = false
        const progress = this.#progress()
        if (!this.#started) {
          await this.#store.start(this.saved, this.epoch)
          this.#started = true
        }
        this.result = await this.#store.save(this.saved.gameId, this.saved.puzzleId, progress, this.epoch)
        this.failed = false
        this.#done ||= progress.cleared || this.result.status !== 'saved'
        if (this.#stashed && (this.#done || !this.#requested)) {
          clearStash(this.saved.gameId)
          this.#stashed = false
        }
      }
    } catch {
      this.failed = true
      this.stash()
    } finally {
      this.#running = undefined
    }
  }
}
