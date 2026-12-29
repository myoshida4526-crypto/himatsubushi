import { GAMES, type GameId } from '../games.ts'
import { isMedals, isObject, isRecord, isSession, isSettings } from './check.ts'
import { loadSettings, saveSettings, type Settings } from './settings.ts'
import { clearStash, recoverStash } from './stash.ts'
import type { Contents, Store } from './store.ts'

const APP = 'himatsubushi'
/** 出力ファイルの形式番号。読み込み方が変わるときに増やす */
const FORMAT = 1
const PREFIX = 'himatsubushi:'
const LAST_BACKUP = `${PREFIX}last-backup`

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

/** 今の記録をすべて置き換える。途中で失敗したときは、今の記録がそのまま残る */
export async function restoreBackup(store: Store, { createdAt, data }: Backup) {
  const { settings, ...contents } = data
  await store.replaceAll(contents)
  // 置き換える前の控えが、後から取り込まれないようにする。
  for (const { id } of GAMES) clearStash(id)
  saveSettings(settings)
  saveLastBackup(createdAt)
}

/** 記録・途中の問題・メダル・設定をすべて消す。失敗したときは何も消えない */
export async function resetAll(store: Store) {
  await store.replaceAll({ records: {}, sessions: {}, medals: {} })
  try {
    // 同じ場所で公開する他のアプリの内容には触れない。
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)
    for (const key of keys) if (key.startsWith(PREFIX)) localStorage.removeItem(key)
  } catch { /* 使えないときは、消すものもない */ }
}

export function loadLastBackup(): number | undefined {
  try {
    return Number(localStorage.getItem(LAST_BACKUP)) || undefined
  } catch {
    return undefined
  }
}
export function saveLastBackup(at: number) {
  try {
    localStorage.setItem(LAST_BACKUP, String(at))
  } catch { /* 日時を残せなくても、出力はできている */ }
}
