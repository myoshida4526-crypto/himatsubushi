import { useEffect, useState } from 'preact/hooks'
import { playSound } from '../sound.ts'
import { loadSettings, saveSettings, type Settings } from '../storage/settings.ts'
import { DataSection } from './DataSection.tsx'
import { Screen } from './Screen.tsx'
import { applyTheme, deviceTheme } from './theme.ts'

const THEMES = [{ id: 'light', name: 'ライト' }, { id: 'dark', name: 'ダーク' }] as const

export function SettingsScreen() {
  const [settings, setSettings] = useState(loadSettings)
  const change = (part: Partial<Settings>) => {
    const next = { ...settings, ...part }
    saveSettings(next)
    setSettings(next)
  }
  const reload = () => {
    const next = loadSettings()
    setSettings(next)
    applyTheme(next.theme)
  }
  useEffect(() => {
    // 別のタブで復元・初期化した設定を、この画面の古い設定で上書きしない。
    window.addEventListener('storage', reload)
    return () => window.removeEventListener('storage', reload)
  }, [])
  return (
    <Screen title="設定">
      <fieldset>
        <legend>画面の明るさ</legend>
        <div class="actions">
          {THEMES.map(({ id, name }) => (
            <label key={id} class="choice">
              <input
                type="radio" name="theme" checked={(settings.theme ?? deviceTheme()) === id}
                onChange={() => { change({ theme: id }); applyTheme(id) }}
              />
              <span>{name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label class="choice">
        <span>効果音</span>
        <input
          type="checkbox" role="switch" checked={settings.sound}
          onChange={(e) => { change({ sound: e.currentTarget.checked }); playSound('tap') }}
        />
      </label>
      <DataSection onReplaced={reload} />
    </Screen>
  )
}
