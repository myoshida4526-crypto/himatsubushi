import type { QuizState } from '../games/quiz/engine.ts'
import { continues, dropSamples, isSameProgress, separateSamples, tally, type QuizRecord } from '../games/quiz/tally.ts'
import type { GameId } from '../games.ts'

/** 1ゲームにつき1件だけ持つ、途中経過 */
export type Session<S> = {
  gameId: GameId
  puzzleId: string
  /** ゲームごとの状態の形式番号。形を変えたら増やす */
  formatVersion: number
  variant: string
  initial: S
  state: S
  playMs: number
  cleared: boolean
  /** 一度クリアした問題への再挑戦。プレイ時間だけを累計に加え、クリア数には数えない */
  replay?: boolean
}
export type NewSession<S> = Pick<Session<S>, 'gameId' | 'puzzleId' | 'formatVersion' | 'variant' | 'initial' | 'replay'>

/** 1ゲーム分の累計。count はクリア数(クイズは正式な問題の正解数)、byVariant はその難易度別(クイズはジャンル別)の内訳 */
export type GameRecord = {
  count: number
  byVariant: Record<string, number>
  playMs: number
  /** クイズだけが持つ、回答数と出題履歴 */
  quiz?: QuizRecord
}

/** ある時点の状態と、その問題を始めてからの合計プレイ時間 */
export type Progress<S> = { state: S; playMs: number; cleared: boolean }

export type SaveResult =
  /** variantCount は遊んだ難易度の累計クリア数。クイズは正式な問題の累計正解数 */
  | { status: 'saved' | 'already-cleared'; playMs: number; variantCount: number }
  /** 別のタブなどで新しい問題が始まっていた、または先へ進んでいた */
  | { status: 'stale' }

const DB_VERSION = 1
const emptyRecord = (): GameRecord => ({ count: 0, byVariant: {}, playMs: 0 })

const wait = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

export class Store {
  readonly name: string
  #db: Promise<IDBDatabase> | undefined

  #timeoutMs: number

  constructor(name = 'himatsubushi', timeoutMs = 5000) {
    this.name = name
    this.#timeoutMs = timeoutMs
  }

  #open(): Promise<IDBDatabase> {
    return (this.#db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.name, DB_VERSION)
      request.onupgradeneeded = (event) => {
        // 形式を変えるときは DB_VERSION を増やし、既存の記録を残したまま段階的に移行する。
        if (event.oldVersion < 1) {
          request.result.createObjectStore('sessions')
          request.result.createObjectStore('records')
        }
      }
      request.onsuccess = () => {
        // 別のタブが新しい版で開くのを妨げない。
        request.result.onversionchange = () => this.close()
        request.result.onclose = () => { this.#db = undefined }
        resolve(request.result)
      }
      request.onerror = () => reject(request.error)
    }).catch((e) => {
      this.#db = undefined
      throw e
    }))
  }

  close() {
    void this.#db?.then((db) => db.close(), () => {})
    this.#db = undefined
  }

  /**
   * work の全体が1つの処理単位になり、途中で失敗した場合は何も書かれない。
   * 保存先が応答しないときも、待ち続けずに取り消して失敗とする。
   */
  async #transaction<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    let tx: IDBTransaction | undefined
    let expired = false
    const abort = () => {
      try { tx?.abort() } catch { /* すでに終了している */ }
    }
    const run = async () => {
      const db = await this.#open()
      if (expired) throw new Error('時間切れの後に開きました')
      const current = (tx = db.transaction(['sessions', 'records'], mode))
      const done = new Promise<void>((resolve, reject) => {
        current.oncomplete = () => resolve()
        current.onabort = () => reject(current.error ?? new Error('保存が中断されました'))
      })
      const working = work(current).catch((error) => {
        // 例外で抜けただけでは、それまでの書き込みが確定してしまうため、明示的に取り消す。
        abort()
        throw error
      })
      const [result] = await Promise.all([working, done])
      return result
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        expired = true
        if (tx) abort()
        else this.#db = undefined // 次回は開き直す
        reject(new Error('保存先が応答しません'))
      }, this.#timeoutMs)
    })
    try {
      return await Promise.race([run(), timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  session<S>(gameId: GameId): Promise<Session<S> | undefined> {
    return this.#transaction('readonly', (tx) => wait<Session<S> | undefined>(tx.objectStore('sessions').get(gameId)))
  }

  record(gameId: GameId): Promise<GameRecord> {
    return this.#transaction('readonly', async (tx) =>
      this.#read(gameId, await wait<GameRecord | undefined>(tx.objectStore('records').get(gameId))))
  }

  #read(gameId: GameId, record = emptyRecord()): GameRecord {
    return gameId === 'quiz' ? separateSamples(record) : record
  }

  /** 正式な問題が収録されたジャンルの、見本問題の成績と出題履歴を消す。ほかの記録は変えない */
  dropQuizSamples(genres: readonly string[]): Promise<void> {
    return this.#transaction('readwrite', async (tx) => {
      const records = tx.objectStore('records')
      const record = await wait<GameRecord | undefined>(records.get('quiz'))
      if (record) records.put(dropSamples(separateSamples(record), genres), 'quiz')
    })
  }

  async start<S>(input: NewSession<S>): Promise<Session<S>> {
    const session: Session<S> = { ...input, state: input.initial, playMs: 0, cleared: false }
    await this.#transaction('readwrite', (tx) => wait(tx.objectStore('sessions').put(session, input.gameId)))
    return session
  }

  /**
   * 途中経過と累計を同時に更新する。クリア数は、保存済みの問題が未クリアのときだけ増やすため、
   * 再起動・再送・複数タブがあっても二重に数えない。再挑戦のクリアは数えない。
   * クイズは、保存済みの内容の続きだけを受け付け、増えた回答だけを成績と出題履歴に加える。
   */
  save<S>(gameId: GameId, puzzleId: string, progress: Progress<S>): Promise<SaveResult> {
    return this.#transaction('readwrite', async (tx): Promise<SaveResult> => {
      const sessions = tx.objectStore('sessions')
      const records = tx.objectStore('records')
      const session = await wait<Session<S> | undefined>(sessions.get(gameId))
      if (session?.puzzleId !== puzzleId) return { status: 'stale' }
      const quiz = gameId === 'quiz' ? { before: session.state as QuizState, after: progress.state as QuizState } : undefined
      if (quiz && !(session.cleared ? isSameProgress : continues)(quiz.before, quiz.after)) return { status: 'stale' }
      const record = this.#read(gameId, await wait<GameRecord | undefined>(records.get(gameId)))
      const status = session.cleared ? 'already-cleared' : 'saved'
      if (!session.cleared) {
        const addedMs = Math.max(0, progress.playMs - session.playMs)
        session.state = progress.state
        session.playMs += addedMs
        session.cleared = progress.cleared
        if (quiz) tally(record, quiz.before, quiz.after, addedMs)
        else record.playMs += addedMs
        if (!quiz && progress.cleared && !session.replay) {
          record.count += 1
          record.byVariant[session.variant] = (record.byVariant[session.variant] ?? 0) + 1
        }
        sessions.put(session, gameId)
        records.put(record, gameId)
      }
      return { status, playMs: session.playMs, variantCount: quiz ? record.count : record.byVariant[session.variant] ?? 0 }
    })
  }
}
