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
  /** 正解を表示して終えた。cleared も true になるが、クリア数には数えない */
  revealed?: boolean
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

/**
 * ある時点の状態と、その問題を始めてからの合計プレイ時間。
 * cleared は、これ以上進まないこと。revealed が付いていれば、クリアではなく正解の表示で終わっている。
 */
export type Progress<S> = { state: S; playMs: number; cleared: boolean; revealed?: boolean }

export type SaveResult =
  /**
   * variantCount は遊んだ難易度の累計クリア数。クイズは正式な問題の累計正解数。
   * revealed は、正解の表示で終わった問題として保存されていること。
   */
  | { status: 'saved' | 'already-cleared'; playMs: number; variantCount: number; revealed?: true }
  /** 別のタブなどで新しい問題が始まっていた、または先へ進んでいた。replaced は、復元か初期化が行われていたとき */
  | { status: 'stale'; replaced?: true }

/**
 * 復元・初期化のたびに増える番号。まだなければ 0。
 * 途中経過を書くときに、読み込んだときの番号を添える。違っていれば、置き換える前の古い内容なので書かない。
 * null は、番号をまだ読めていないこと。このときは照合しない。
 */
export type Epoch = number | null

/** 保存しているものすべて */
export type Contents = {
  records: Partial<Record<GameId, GameRecord>>
  sessions: Partial<Record<GameId, Session<unknown>>>
  medals: Medals
}

/** メダルは、これまでの記録の形を変えないよう、同じ保存場所の別の項目に置く */
const MEDALS = 'medals'
const EPOCH = 'epoch'
const DB_VERSION = 1
/** 取り消せなかったため、書き込みが確定したかどうかがわからない */
class UnknownOutcome extends Error {}

const readEpoch = async (tx: IDBTransaction) => (await wait<number | undefined>(tx.objectStore('records').get(EPOCH))) ?? 0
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
  /** 途中の問題を最後に読み込んだときの番号 */
  epoch: Epoch = null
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
      try {
        tx?.abort()
        return true
      } catch {
        return false // すでに確定に入っているか、終了している
      }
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
        if (!tx) this.#db = undefined // 次回は開き直す
        reject(abort() ? new Error('保存先が応答しません') : new UnknownOutcome('保存先が応答しません'))
      }, this.#timeoutMs)
    })
    try {
      return await Promise.race([run(), timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  session<S>(gameId: GameId): Promise<Session<S> | undefined> {
    return this.#transaction('readonly', async (tx) => {
      const epoch = await readEpoch(tx)
      const session = await wait<Session<S> | undefined>(tx.objectStore('sessions').get(gameId))
      this.epoch = epoch
      return session
    })
  }

  /** epoch の後に、復元か初期化が行われたか。確かめられないときは false */
  async replacedSince(epoch: Epoch): Promise<boolean> {
    if (epoch === null) return false
    return this.#transaction('readonly', async (tx) => (await readEpoch(tx)) !== epoch).catch(() => false)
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

  /**
   * すべてを消して contents に置き換える。途中で失敗したら、何も変わらない。
   * beforeCommit は、すべて書き終えて確定する直前に呼ぶ。例外を投げると、書き込みを取り消す。
   * 置き換わったかどうかを確かめられなければ 'unknown' を返す。
   */
  async replaceAll(contents: Contents, beforeCommit = () => {}): Promise<'replaced' | 'unknown'> {
    let next = 0
    try {
      await this.#transaction('readwrite', async (tx) => {
        next = (await readEpoch(tx)) + 1
        await this.#replace(tx, contents, next)
        beforeCommit()
      })
      return 'replaced'
    } catch (error) {
      if (!(error instanceof UnknownOutcome)) throw error
      // 番号が進んでいれば、置き換えは確定している。
      const now = await this.#transaction('readonly', readEpoch).catch(() => undefined)
      if (now === undefined) return 'unknown'
      if (now === next) return 'replaced'
      throw error
    }
  }

  async #replace(tx: IDBTransaction, { records, sessions, medals }: Contents, epoch: number) {
    const [toRecords, toSessions] = [tx.objectStore('records'), tx.objectStore('sessions')]
    toRecords.clear()
    toSessions.clear()
    for (const [id, record] of Object.entries(records)) toRecords.put(record, id)
    for (const [id, session] of Object.entries(sessions)) toSessions.put(session, id)
    if (Object.keys(medals).length) toRecords.put(medals, MEDALS)
    await wait(toRecords.put(epoch, EPOCH))
  }

  /** 正式な問題が収録されたジャンルの、見本問題の成績と出題履歴を消す。ほかの記録は変えない */
  dropQuizSamples(genres: readonly string[]): Promise<void> {
    return this.#transaction('readwrite', async (tx) => {
      const records = tx.objectStore('records')
      const record = await wait<GameRecord | undefined>(records.get('quiz'))
      if (record) records.put(dropSamples(separateSamples(record), genres), 'quiz')
    })
  }

  /** 復元か初期化の前に作った問題なら、何も書かない。そのことは、続く save の結果でわかる */
  async start<S>(input: NewSession<S>, epoch: Epoch = null): Promise<Session<S>> {
    const session: Session<S> = { ...input, state: input.initial, playMs: 0, cleared: false }
    await this.#transaction('readwrite', async (tx) => {
      if (epoch !== null && (await readEpoch(tx)) !== epoch) return
      await wait(tx.objectStore('sessions').put(session, input.gameId))
    })
    return session
  }

  /**
   * 途中経過と累計を同時に更新する。クリア数は、保存済みの問題が未クリアのときだけ増やすため、
   * 再起動・再送・複数タブがあっても二重に数えない。再挑戦のクリアと、正解を表示した問題は数えない。
   * クイズは、保存済みの内容の続きだけを受け付け、増えた回答だけを成績と出題履歴に加える。
   * 到達点に達したら、同じ処理単位でメダルも付ける。
   */
  async save<S>(gameId: GameId, puzzleId: string, progress: Progress<S>, epoch: Epoch = null): Promise<SaveResult> {
    let award: Award | undefined
    const result = await this.#transaction('readwrite', async (tx): Promise<SaveResult> => {
      const sessions = tx.objectStore('sessions')
      const records = tx.objectStore('records')
      if (epoch !== null && (await readEpoch(tx)) !== epoch) return { status: 'stale', replaced: true }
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
        if (progress.revealed) session.revealed = true
        if (quiz) tally(record, quiz.before, quiz.after, addedMs)
        else record.playMs += addedMs
        if (!quiz && progress.cleared && !session.replay && !session.revealed) {
          record.count += 1
          record.byVariant[session.variant] = (record.byVariant[session.variant] ?? 0) + 1
        }
        sessions.put(session, gameId)
        records.put(record, gameId)
        if (record.count > countBefore) award = await this.#award(records, gameId, countBefore, record.count)
      }
      return {
        status, playMs: session.playMs, variantCount: quiz ? record.count : record.byVariant[session.variant] ?? 0,
        ...(session.revealed ? { revealed: true } : {}),
      }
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
