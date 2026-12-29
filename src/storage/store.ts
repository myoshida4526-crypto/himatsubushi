import type { QuizState } from '../games/quiz/engine.ts'
import { continues, dropSamples, isSameProgress, separateSamples, tally, type QuizRecord } from '../games/quiz/tally.ts'
import { GAMES, type GameId } from '../games.ts'
import { TITLE_GOAL, grant, masterMedal, missing, type Award, type Medals } from '../medals/medals.ts'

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

/** 保存しているものすべて */
export type Contents = {
  records: Partial<Record<GameId, GameRecord>>
  sessions: Partial<Record<GameId, Session<unknown>>>
  medals: Medals
}

/** メダルは、これまでの記録の形を変えないよう、同じ保存場所の別の項目に置く */
const MEDALS = 'medals'
const DB_VERSION = 1
const emptyRecord = (): GameRecord => ({ count: 0, byVariant: {}, playMs: 0 })

const wait = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

export class Store {
  readonly name: string
  /** 新しいメダルを記録し終えたときに呼ぶ */
  onAward: ((award: Award) => void) | undefined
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

  /** 獲得済みのメダル。メダルがなかった版の記録に、到達済みのものがあれば付ける */
  medals(): Promise<Medals> {
    return this.#transaction('readwrite', (tx) => this.#settle(tx))
  }

  async #settle(tx: IDBTransaction): Promise<Medals> {
    const store = tx.objectStore('records')
    const before = (await wait<Medals | undefined>(store.get(MEDALS))) ?? {}
    let medals = before
    for (const { id } of GAMES) {
      const { count } = this.#read(id, await wait<GameRecord | undefined>(store.get(id)))
      medals = grant(medals, id, missing(medals[id], count), { at: Date.now(), before: true })
    }
    if (medals !== before) store.put(medals, MEDALS)
    return medals
  }

  /** ある1時点の、保存しているものすべて */
  contents(): Promise<Contents> {
    return this.#transaction('readwrite', async (tx) => {
      const contents: Contents = { records: {}, sessions: {}, medals: await this.#settle(tx) }
      for (const { id } of GAMES) {
        const record = await wait<GameRecord | undefined>(tx.objectStore('records').get(id))
        const session = await wait<Session<unknown> | undefined>(tx.objectStore('sessions').get(id))
        if (record) contents.records[id] = this.#read(id, record)
        if (session) contents.sessions[id] = session
      }
      return contents
    })
  }

  /** すべてを消して contents に置き換える。途中で失敗したら、何も変わらない */
  replaceAll({ records, sessions, medals }: Contents): Promise<void> {
    return this.#transaction('readwrite', async (tx) => {
      const [toRecords, toSessions] = [tx.objectStore('records'), tx.objectStore('sessions')]
      toRecords.clear()
      toSessions.clear()
      for (const [id, record] of Object.entries(records)) toRecords.put(record, id)
      for (const [id, session] of Object.entries(sessions)) toSessions.put(session, id)
      if (Object.keys(medals).length) toRecords.put(medals, MEDALS)
    })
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
   * 到達点に達したら、同じ処理単位でメダルも付ける。
   */
  async save<S>(gameId: GameId, puzzleId: string, progress: Progress<S>): Promise<SaveResult> {
    let award: Award | undefined
    const result = await this.#transaction('readwrite', async (tx): Promise<SaveResult> => {
      const sessions = tx.objectStore('sessions')
      const records = tx.objectStore('records')
      const session = await wait<Session<S> | undefined>(sessions.get(gameId))
      if (session?.puzzleId !== puzzleId) return { status: 'stale' }
      const quiz = gameId === 'quiz' ? { before: session.state as QuizState, after: progress.state as QuizState } : undefined
      if (quiz && !(session.cleared ? isSameProgress : continues)(quiz.before, quiz.after)) return { status: 'stale' }
      const record = this.#read(gameId, await wait<GameRecord | undefined>(records.get(gameId)))
      const status = session.cleared ? 'already-cleared' : 'saved'
      if (!session.cleared) {
        const countBefore = record.count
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
        if (record.count > countBefore) award = await this.#award(records, gameId, countBefore, record.count)
      }
      return { status, playMs: session.playMs, variantCount: quiz ? record.count : record.byVariant[session.variant] ?? 0 }
    })
    if (award) this.onAward?.(award)
    return result
  }

  async #award(records: IDBObjectStore, gameId: GameId, countBefore: number, count: number): Promise<Award | undefined> {
    const at = Date.now()
    const stored = (await wait<Medals | undefined>(records.get(MEDALS))) ?? {}
    const past = grant(stored, gameId, missing(stored[gameId], countBefore), { at, before: true })
    const goals = missing(past[gameId], count)
    const medals = grant(past, gameId, goals, { at })
    if (medals !== stored) records.put(medals, MEDALS)
    if (!goals.length) return undefined
    const title = goals.includes(TITLE_GOAL)
    return { gameId, goals, title, master: title && masterMedal(medals) !== undefined }
  }
}
