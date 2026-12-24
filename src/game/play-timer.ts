/** 画面が見えている間だけ進む、1問の累計プレイ時間 */
export class PlayTimer {
  #now: () => number
  #since: number | undefined
  #total: number

  constructor(initialMs = 0, now: () => number = () => performance.now()) {
    this.#total = initialMs
    this.#now = now
  }
  resume() {
    this.#since ??= this.#now()
  }
  pause() {
    this.#total = this.elapsed()
    this.#since = undefined
  }
  elapsed(): number {
    return this.#total + (this.#since === undefined ? 0 : this.#now() - this.#since)
  }
}
