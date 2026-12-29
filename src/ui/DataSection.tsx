import { useRef, useState } from 'preact/hooks'
import { GAMES } from '../games.ts'
import { store } from '../storage/app-store.ts'
import { createBackup, loadLastBackup, parseBackup, resetAll, restoreBackup, saveLastBackup, type Backup } from '../storage/backup.ts'
import type { Contents } from '../storage/store.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { fileStamp, formatDateTime } from './format-date.ts'
import { isIos } from './platform.ts'

/** これより大きいファイルは、読み込む前に断る */
const MAX_BYTES = 20 * 1024 * 1024

type Confirm = { message: string; action: string; run: () => Promise<string> }
type Notice = { text: string; failed?: boolean }

/** 今の記録がどう変わるかを、ゲームごとに1行で示す */
const changes = (from: Contents, to: Contents) => GAMES.map(({ id, name }) => {
  const [before, after] = [from, to].map(({ records }) => records[id]?.count ?? 0)
  return `${name} ${before} → ${after}${id === 'quiz' ? '問' : '回'}`
}).join('\n')

/** 保存できたか、保存先を選ぶ画面を開いた後なら true。利用者がやめたら false */
async function handOver(text: string, name: string) {
  const file = new File([text], name, { type: 'application/json' })
  // ホーム画面から開いたiPhoneでは、共有からでないと「ファイル」やクラウドに保存しにくい。
  if (isIos() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (error) {
      if ((error as Error).name === 'AbortError') return false
      // 共有できないときは、ダウンロードに切り替える。
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return true
}

/** 設定画面のデータ欄。onReplaced は、復元か初期化で設定が変わったときに呼ぶ */
export function DataSection({ onReplaced }: { onReplaced: () => void }) {
  const [last, setLast] = useState(loadLastBackup)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const [confirm, setConfirm] = useState<Confirm>()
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

  const save = () => work(async () => {
    const backup = await createBackup(store).catch(() => {
      throw new Error('バックアップを作れませんでした。もう一度お試しください。')
    })
    if (!(await handOver(backup.text, `himatsubushi-backup-${fileStamp(backup.createdAt)}.json`))) return undefined
    saveLastBackup(backup.createdAt)
    setLast(backup.createdAt)
    const skipped = GAMES.filter(({ id }) => backup.skipped.includes(id)).map(({ name }) => name)
    return `バックアップを出力しました。${skipped.length ? `ただし、${skipped.join('・')}の途中の問題は読み取れないため含まれていません。` : ''}`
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
        await restoreBackup(store, backup).catch(() => { throw new Error(`復元できませんでした。${unchanged}`) })
        return '復元しました。'
      },
    })
    return undefined
  })

  const reset = () => setConfirm({
    message: 'すべての記録・途中の問題・メダル・称号・設定を消して、最初の状態に戻します。元には戻せません。\n\n残しておきたいときは、先にバックアップしてください。',
    action: 'すべて消す',
    run: async () => {
      await resetAll(store).catch(() => { throw new Error('消去できませんでした。今の記録は変わっていません。') })
      return 'すべての記録を消しました。'
    },
  })

  return (
    <section class="card stack" aria-label="データ">
      <h2>データ</h2>
      <p class="small">記録はこの端末の中だけにあります。機種変更の前や、ときどきの控えに、バックアップを保存してください。</p>
      <dl><div><dt>最終バックアップ</dt><dd>{last ? formatDateTime(last) : 'まだありません'}</dd></div></dl>
      <button type="button" class="primary" disabled={busy} onClick={() => void save()}>バックアップを保存</button>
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
      <button type="button" class="danger" disabled={busy} onClick={reset}>データをすべて消す</button>
      {confirm && (
        <ConfirmDialog
          message={confirm.message} action={confirm.action}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => {
            setConfirm(undefined)
            void work(async () => {
              const text = await confirm.run()
              setLast(loadLastBackup())
              onReplaced()
              return text
            })
          }}
        />
      )}
    </section>
  )
}
