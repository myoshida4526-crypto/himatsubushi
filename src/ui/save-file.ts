// バックアップのファイルを利用者に渡す。ブラウザがアプリに教えてくれる範囲だけを結果として返す。
import type { SavedBy } from '../storage/backup.ts'
import { isAndroid, isIos } from './platform.ts'

type Picker = (options: {
  suggestedName: string; id?: string; startIn?: string
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<FileSystemFileHandle>
const picker = () => (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker?.bind(window)

/** この端末でいちばん確実に、利用者が保存先を選べる方法 */
export function saveMethod(): SavedBy {
  if (picker()) return 'picker'
  // ホーム画面から開いたiPhoneでは、共有からでないと「ファイル」やクラウドに保存しにくい。
  const sample = new File(['{}'], 'himatsubushi-backup.json', { type: 'application/json' })
  return isIos() && navigator.canShare?.({ files: [sample] }) ? 'share' : 'download'
}

/**
 * saved:書き込んだファイルを読み直し、同じ内容だと確かめた。
 * handed:共有画面かブラウザに渡した。保存が終わったかどうかはわからない。
 * canceled:利用者がやめた。
 */
export type SaveOutcome = { status: 'saved' | 'handed'; name: string; by: SavedBy } | { status: 'canceled' }

export async function saveFile(text: string, name: string, method = saveMethod()): Promise<SaveOutcome> {
  if (method === 'picker') {
    let handle: FileSystemFileHandle | undefined
    try {
      handle = await picker()!({
        suggestedName: name, id: 'himatsubushi-backup', startIn: 'documents',
        types: [{ description: '「ひまつぶし」のバックアップ', accept: { 'application/json': ['.json'] } }],
      })
    } catch (error) {
      if ((error as Error).name === 'AbortError') return { status: 'canceled' }
      throw new Error('保存先を選ぶ画面を開けませんでした。')
    }
    try {
      const writer = await handle.createWritable()
      await writer.write(text)
      await writer.close()
      if (await (await handle.getFile()).text() !== text) throw new Error('内容が違う')
    } catch {
      throw new Error('選んだ場所に正しく保存できませんでした。途中までのファイルが残っていることがありますが、復元には使えません。')
    }
    return { status: 'saved', name: handle.name, by: 'picker' }
  }
  const file = new File([text], name, { type: 'application/json' })
  if (method === 'share') {
    try {
      await navigator.share({ files: [file] })
    } catch (error) {
      if ((error as Error).name === 'AbortError') return { status: 'canceled' }
      throw new Error('共有画面を開けませんでした。')
    }
    return { status: 'handed', name, by: 'share' }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return { status: 'handed', name, by: 'download' }
}

const device = () => (isIos() ? 'ios' : isAndroid() ? 'android' : 'pc')

/** 保存する前に、これから何が起きるかを示す */
export const BEFORE: Record<SavedBy, string> = {
  picker: '押すと、保存先を選ぶ画面が開きます。',
  share: '押すと、共有画面が開きます。「“ファイル”に保存」を選ぶと、保存先のフォルダーを選べます。',
  download: 'このブラウザでは、アプリから保存先を選ぶ画面を開けません。ブラウザのダウンロードとして保存されます。',
}

/** 保存先について、わかっていることだけを短く示す */
export const PLACE: Record<SavedBy, string> = {
  picker: '保存画面で選んだ場所',
  share: '共有画面で選んだ場所',
  download: 'ブラウザのダウンロード先',
}

/** 保存先の名前をアプリが取得できないことと、具体的な探し方 */
export function howToFind(by: SavedBy): string[] {
  const reason = {
    picker: 'フォルダーの名前は、ブラウザの制約でアプリからは確認できません。保存画面で選んだ場所にあります。',
    share: '保存先は、iPhone・iPadの制約でアプリからは確認できません。共有画面で選んだ場所にあります。',
    download: '保存先は、ブラウザの制約でアプリからは確認できません。ブラウザの設定で決まっています。',
  }[by]
  const steps = {
    ios: by === 'download'
      ? ['「ファイル」アプリを開き、「ブラウズ」から「ダウンロード」を見ます。', '見つからないときは、「ファイル」アプリの検索欄に himatsubushi と入力します。']
      : ['「“ファイル”に保存」を選んだときは、「ファイル」アプリの検索欄に himatsubushi と入力します。', 'メールやほかのアプリを選んだときは、そのアプリの中を見ます。'],
    android: by === 'download'
      ? ['「Files」(または「ファイル」)アプリを開き、「ダウンロード」を見ます。', '見つからないときは、Chromeの右上の「⋮」から「ダウンロード」を開きます。']
      : ['「Files」(または「ファイル」)アプリの検索欄に himatsubushi と入力します。', 'Googleドライブなどを選んだときは、そのアプリの中を検索します。'],
    pc: by === 'download'
      ? ['ブラウザのダウンロード一覧を開き、「フォルダーを開く」や「Finderに表示」を選びます(ChromeとEdgeは、WindowsではCtrl+Jで開きます)。', '多くの場合は「ダウンロード」フォルダーにあります。']
      : ['エクスプローラーやFinderで、上のファイル名を検索します。', 'もう一度「バックアップを保存」を押すと、前回の場所が開くことがあります。'],
  }[device()]
  return [reason, ...steps]
}
