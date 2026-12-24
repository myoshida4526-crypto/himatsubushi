// 起動直後の画面の色に使うため、すぐに読めるlocalStorageへ保存する。
const KEY = 'himatsubushi:settings'

export type Theme = 'light' | 'dark'
/** theme が未指定のときは、端末の明暗設定に従う */
export type Settings = { sound: boolean; theme: Theme | undefined }

export function loadSettings(): Settings {
  let raw: Partial<Record<keyof Settings, unknown>> | null = null
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    // 読めないときは初期設定で動かす。
  }
  return {
    sound: raw?.sound === true,
    theme: raw?.theme === 'light' || raw?.theme === 'dark' ? raw.theme : undefined,
  }
}

export function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // 保存できなくても、今回の起動中は設定を使える。
  }
}
