import { GAMES, type GameId } from '../games.ts'
import { isMedals, isObject, isRecord, isSession, isSettings } from './check.ts'
import { SETTINGS_KEY, loadSettings, type Settings } from './settings.ts'
import { STASH_PREFIX, recoverStash } from './stash.ts'
import type { Contents, Store } from './store.ts'

const APP = 'himatsubushi'
/** 出力ファイルの形式番号。読み込み方が変わるときに増やす */
const FORMAT = 1
const PREFIX = 'himatsubushi:'
const LAST_BACKUP = `${PREFIX}last-backup`
/** 前回のファイル名と渡し方 */
const LAST_FILE = `${PREFIX}last-backup-file`

export type BackupData = Contents & { settings: Settings }
export type Backup = { createdAt: number; data: BackupData }

/** 破損を見つけるための値(CRC-32)。改変を防ぐためのものではない */
function checksum(text: string) {
  let crc = ~0
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (~crc >>> 0).toString(16).padStart(8, '0')
}
const sumOf = (createdAt: unknown, data: unknown) => checksum(JSON.stringify([createdAt, data]))

export const seal = (data: BackupData, createdAt: number) =>
  JSON.stringify({ app: APP, formatVersion: FORMAT, createdAt, checksum: sumOf(createdAt, data), data })

/** すべての記録を1つの文字列にする。skipped は、壊れていて含められなかった途中の問題 */
export async function createBackup(store: Store): Promise<{ text: string; createdAt: number; skipped: GameId[] }> {
  for (const { id } of GAMES) await recoverStash(store, id)
  const contents = await store.contents()
  const skipped = GAMES.map(({ id }) => id).filter((id) => contents.sessions[id] && !isSession(id, contents.sessions[id]))
  for (const id of skipped) delete contents.sessions[id]
  const createdAt = Date.now()
  const text = seal({ ...contents, settings: loadSettings() }, createdAt)
  parseBackup(text) // 復元できないファイルを渡さない
  return { text, createdAt, skipped }
}

/** 中身をすべて確かめる。扱えないファイルなら、利用者に見せる文を持つ例外を投げる */
export function parseBackup(text: string): Backup {
  let file: unknown
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('「ひまつぶし」のバックアップではないか、ファイルが壊れています。')
  }
  if (!isObject(file) || file.app !== APP) throw new Error('「ひまつぶし」のバックアップではありません。')
  const { formatVersion, createdAt, data } = file
  if (typeof formatVersion === 'number' && formatVersion > FORMAT) {
    throw new Error('新しい版の「ひまつぶし」で作られたバックアップです。アプリを更新してから、もう一度お試しください。')
  }
  if (formatVersion !== FORMAT || !Number.isSafeInteger(createdAt) || (createdAt as number) < 0
    || file.checksum !== sumOf(createdAt, data) || !isData(data)) {
    throw new Error('バックアップのファイルが壊れています。')
  }
  return { createdAt: createdAt as number, data }
}

function isData(data: unknown): data is BackupData {
  if (!isObject(data)) return false
  const { records, sessions, medals, settings } = data
  if (!isObject(records) || !isObject(sessions) || !isObject(medals) || !isSettings(settings)) return false
  const known = (part: object) => Object.keys(part).every((key) => GAMES.some(({ id }) => id === key))
  return known(records) && known(sessions) && known(medals) && GAMES.every(({ id }) =>
    (!(id in records) || isRecord(id, records[id])) && (!(id in sessions) || isSession(id, sessions[id]))
    && (!(id in medals) || isMedals(medals[id], (records[id] as { count: number } | undefined)?.count ?? 0)))
}

/** leftover は、使い終えた古い控えを消せずに残ったこと。残っていても、番号が違うため取り込まれない */
export type Replaced = { leftover: boolean }

/** 今の記録と設定をすべて置き換える。途中で失敗したときは元のまま残し、利用者に見せる文を持つ例外を投げる */
export const restoreBackup = (store: Store, { createdAt, data }: Backup) => {
  const { settings, ...contents } = data
  return replace(store, '復元', contents, () => new Map([
    [SETTINGS_KEY, JSON.stringify(settings)], [LAST_BACKUP, String(createdAt)], [LAST_FILE, null],
  ]))
}

/** 記録・途中の問題・メダル・設定をすべて消す。失敗したときの扱いは復元と同じ */
export const resetAll = (store: Store) => replace(store, '初期化', { records: {}, sessions: {}, medals: {} },
  () => new Map([SETTINGS_KEY, LAST_BACKUP, LAST_FILE, ...ownKeys()].filter((key) => !key.startsWith(STASH_PREFIX)).map((key) => [key, null])))

/** 同じ場所で公開する他のアプリの内容には触れない */
const ownKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((key) => key?.startsWith(PREFIX)) as string[]

/**
 * 記録(IndexedDB)と設定(localStorage)は、まとめて確定できない。
 * そこで、記録を書き終えて確定する直前に設定を書き換え、どちらかに失敗したら両方を元に戻す。
 */
async function replace(store: Store, action: string, contents: Contents, values: () => Map<string, string | null>): Promise<Replaced> {
  let undo: (() => boolean) | undefined
  let outcome: Awaited<ReturnType<Store['replaceAll']>>
  try {
    outcome = await store.replaceAll(contents, () => {
      const next = values()
      const before = new Map([...next.keys()].map((key) => [key, localStorage.getItem(key)]))
      undo = () => writeAll(before)
      for (const [key, value] of next) write(key, value)
    })
  } catch (cause) {
    if (undo && !undo()) {
      throw new Error(`${action}できませんでした。今の記録は変わっていませんが、設定(画面の明るさ・効果音)が変わった可能性があります。`, { cause })
    }
    throw new Error(`${action}できませんでした。今の記録と設定は変わっていません。`, { cause })
  }
  if (outcome === 'unknown') {
    throw new Error(`${action}が終わったか確かめられませんでした。アプリを開き直し、プレイ記録と設定を確かめてください。`)
  }
  // 確定する前に消すと、直後に閉じられたとき、まだ記録していないクリアを失う。
  try {
    return { leftover: !writeAll(new Map(ownKeys().filter((key) => key.startsWith(STASH_PREFIX)).map((key) => [key, null]))) }
  } catch {
    return { leftover: true }
  }
}

/** 1件書き換える(null なら消す)。例外が出なくても、読み直して違っていれば失敗とする */
function write(key: string, value: string | null) {
  if (localStorage.getItem(key) === value) return
  if (value === null) localStorage.removeItem(key)
  else localStorage.setItem(key, value)
  if (localStorage.getItem(key) !== value) throw new Error('設定を書き換えられませんでした')
}
/** 1件失敗しても残りを続ける。すべて書けたら true */
function writeAll(values: Map<string, string | null>) {
  let ok = true
  for (const [key, value] of values) {
    try { write(key, value) } catch { ok = false }
  }
  return ok
}

/** picker は保存先を選ぶ画面、share は共有画面、download はブラウザのダウンロードで渡したこと */
export type SavedBy = 'picker' | 'share' | 'download'
export type LastBackup = { at: number; file?: { name: string; by: SavedBy } }

export function loadLastBackup(): LastBackup | undefined {
  try {
    const at = Number(localStorage.getItem(LAST_BACKUP))
    if (!at) return undefined
    const file = JSON.parse(localStorage.getItem(LAST_FILE) ?? 'null')
    return isObject(file) && typeof file.name === 'string' && ['picker', 'share', 'download'].includes(file.by as string)
      ? { at, file: { name: file.name, by: file.by as SavedBy } } : { at }
  } catch {
    return undefined
  }
}
export function saveLastBackup({ at, file }: LastBackup) {
  // 残せなくても、ファイルは保存できている。
  writeAll(new Map([[LAST_FILE, file ? JSON.stringify(file) : null], [LAST_BACKUP, String(at)]]))
}
