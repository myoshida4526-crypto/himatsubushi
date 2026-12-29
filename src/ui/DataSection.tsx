import { useRef, useState } from 'preact/hooks'
import { GAMES } from '../games.ts'
import { store } from '../storage/app-store.ts'
import {
  createBackup, loadLastBackup, parseBackup, resetAll, restoreBackup, saveLastBackup, type Backup, type LastBackup, type Replaced, type SavedBy,
} from '../storage/backup.ts'
import type { Contents } from '../storage/store.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { fileStamp, formatDateTime } from './format-date.ts'
import { BEFORE, PLACE, howToFind, saveFile, saveMethod } from './save-file.ts'

/** これより大きいファイルは、読み込む前に断る */
const MAX_BYTES = 20 * 1024 * 1024

type Confirm = { message: string; action: string; run: () => Promise<string> }
type Notice = { text: string; failed?: boolean }

/** 今の記録がどう変わるかを、ゲームごとに1行で示す */
const changes = (from: Contents, to: Contents) => GAMES.map(({ id, name }) => {
  const [before, after] = [from, to].map(({ records }) => records[id]?.count ?? 0)
  return `${name} ${before} → ${after}${id === 'quiz' ? '問' : '回'}`
}).join('\n')

/** 記録と設定は置き換わったが、使い終えた控えが残ったときは、そのことも伝える */
const done = (text: string, { leftover }: Replaced) => (leftover
  ? `${text}ただし、以前の途中経過の控えを端末から消せませんでした。今の記録には影響しません。` : text)

/** 設定画面のデータ欄。onReplaced は、復元か初期化で設定が変わったときに呼ぶ */
export function DataSection({ onReplaced }: { onReplaced: () => void }) {
  const [last, setLast] = useState(loadLastBackup)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const [confirm, setConfirm] = useState<Confirm>()
  /** ブラウザや共有画面に渡したが、保存できたかを利用者に確かめていないファイル */
  const [handed, setHanded] = useState<Required<LastBackup>>()
  /** 保存先を選ぶ方法がうまくいかなかった */
  const [failed, setFailed] = useState(false)
  const [method] = useState(saveMethod)
  const picker = useRef<HTMLInputElement>(null)

  async function work(run: () => Promise<string | undefined>) {
    if (busy) return
    setBusy(true)
    setNotice(undefined)
    try {
      const text = await run()
      if (text) setNotice({ text })
    } catch (error) {
      setNotice({ text: (error as Error).message, failed: true })
    }
    setBusy(false)
  }

  const record = (next: Required<LastBackup>) => { saveLastBackup(next); setLast(next); setHanded(undefined) }

  const save = (by: SavedBy) => work(async () => {
    setHanded(undefined)
    const backup = await createBackup(store).catch(() => {
      throw new Error('バックアップを作れませんでした。もう一度お試しください。')
    })
    const outcome = await saveFile(backup.text, `himatsubushi-backup-${fileStamp(backup.createdAt)}.json`, by).catch((error) => {
      setFailed(by !== 'download')
      throw error
    })
    if (outcome.status === 'canceled') return '保存をやめました。バックアップは保存されていません。'
    setFailed(false)
    const { name } = outcome
    const next = { at: backup.createdAt, file: { name, by: outcome.by } }
    const skipped = GAMES.filter(({ id }) => backup.skipped.includes(id)).map((game) => game.name)
    const note = skipped.length ? `\nただし、${skipped.join('・')}の途中の問題は読み取れないため含まれていません。` : ''
    if (outcome.status === 'saved') {
      record(next)
      return `バックアップを保存しました。\nファイル名:${name}\n保存先:${PLACE.picker}(フォルダーの名前は、ブラウザの制約でアプリからは確認できません)${note}`
    }
    setHanded(next)
    return `${outcome.by === 'share' ? '共有画面にファイルを渡しました。' : 'ダウンロードを始めました。'}保存できたかどうかは、アプリからは確認できません。${note}`
  })

  const open = (file: File) => work(async () => {
    const unchanged = '今の記録は変わっていません。'
    let backup: Backup
    let current: Contents
    try {
      if (file.size > MAX_BYTES) throw new Error('「ひまつぶし」のバックアップではありません。')
      const text = await file.text().catch(() => { throw new Error('ファイルを読み込めませんでした。') })
      backup = parseBackup(text)
      current = await store.contents().catch(() => { throw new Error('今の記録を確かめられないため、復元を中止しました。') })
    } catch (error) {
      throw new Error(`${(error as Error).message}${unchanged}`)
    }
    setConfirm({
      message: `${formatDateTime(backup.createdAt)} のバックアップに戻します。今の記録・途中の問題・設定はすべて置き換わり、元には戻せません。\n\n`
        + `累計の変化\n${changes(current, backup.data)}`,
      action: '復元する',
      run: async () => {
        return done('復元しました。', await restoreBackup(store, backup))
      },
    })
    return undefined
  })

  const reset = () => setConfirm({
    message: 'すべての記録・途中の問題・メダル・称号・設定を消して、最初の状態に戻します。元には戻せません。\n\n残しておきたいときは、先にバックアップしてください。',
    action: 'すべて消す',
    run: async () => {
      return done('すべての記録を消しました。', await resetAll(store))
    },
  })

  return (
    <section class="card stack" aria-label="データ">
      <h2>データ</h2>
      <p class="small">記録はこの端末の中だけにあります。機種変更の前や、ときどきの控えに、バックアップを保存してください。</p>
      <dl>
        <div><dt>最終バックアップ</dt><dd>{last ? formatDateTime(last.at) : 'まだありません'}</dd></div>
        {last?.file && <FileInfo {...last.file} />}
      </dl>
      {last?.file && !handed && <Guide by={last.file.by} />}
      <button type="button" class="primary" disabled={busy} onClick={() => void save(method)}>バックアップを保存</button>
      <p class="small">{BEFORE[method]}</p>
      {method !== 'download' && failed && (
        <button type="button" disabled={busy} onClick={() => void save('download')}>ダウンロードとして保存</button>
      )}
      <button type="button" disabled={busy} onClick={() => picker.current!.click()}>バックアップから復元</button>
      {/* 端末やクラウドによって種類の扱いが違い、選べなくなることがあるため、種類では絞らない */}
      <input
        ref={picker} type="file" hidden aria-label="バックアップのファイル"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) void open(file)
        }}
      />
      {notice && <p class="notice" role={notice.failed ? 'alert' : 'status'}>{notice.text}</p>}
      {handed && (
        <div class="notice stack" role="group" aria-label="保存の確認">
          <dl><FileInfo {...handed.file} /></dl>
          <Guide by={handed.file.by} open />
          <p>ファイルを保存できましたか?</p>
          <div class="actions">
            <button type="button" onClick={() => { setHanded(undefined); setFailed(true); setNotice({ text: 'バックアップは保存できていません。もう一度お試しください。', failed: true }) }}>
              できていない
            </button>
            <button type="button" class="primary" onClick={() => { record(handed); setNotice({ text: '最終バックアップとして記録しました。' }) }}>
              保存できた
            </button>
          </div>
        </div>
      )}
      <button type="button" class="danger" disabled={busy} onClick={reset}>データをすべて消す</button>
      {confirm && (
        <ConfirmDialog
          message={confirm.message} action={confirm.action}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => {
            setConfirm(undefined)
            void work(async () => {
              setHanded(undefined)
              try {
                return await confirm.run()
              } finally {
                // 失敗したときも、実際に残っている内容を表示する。
                setLast(loadLastBackup())
                onReplaced()
              }
            })
          }}
        />
      )}
    </section>
  )
}

const FileInfo = ({ name, by }: Required<LastBackup>['file']) => (
  <>
    <div><dt>ファイル名</dt><dd class="file-name">{name}</dd></div>
    <div><dt>保存先</dt><dd>{PLACE[by]}</dd></div>
  </>
)

const Guide = ({ by, open }: { by: SavedBy; open?: boolean }) => (
  <details class="small" open={open}>
    <summary>ファイルの探し方</summary>
    <ul>{howToFind(by).map((line) => <li key={line}>{line}</li>)}</ul>
  </details>
)
