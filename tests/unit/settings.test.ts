import { beforeEach, expect, test, vi } from 'vitest'
import { loadSettings, saveSettings } from '../../src/storage/settings.ts'

let data: Map<string, string>
beforeEach(() => {
  data = new Map()
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) })
})

test('初期設定は効果音OFF、明暗は未指定(端末に従う)', () => {
  expect(loadSettings()).toEqual({ sound: false, theme: undefined })
})
test('保存した設定を読み出せる', () => {
  saveSettings({ sound: true, theme: 'dark' })
  expect(loadSettings()).toEqual({ sound: true, theme: 'dark' })
  expect([...data.keys()]).toEqual(['himatsubushi:settings'])
})
test.each(['{', 'null', '[]', '{"sound":"yes","theme":"blue"}'])('壊れた設定 %s は初期設定として扱う', (text) => {
  data.set('himatsubushi:settings', text)
  expect(loadSettings()).toEqual({ sound: false, theme: undefined })
})
test('保存領域が使えなくても止まらない', () => {
  vi.stubGlobal('localStorage', { getItem: () => { throw new Error() }, setItem: () => { throw new Error() } })
  expect(loadSettings()).toEqual({ sound: false, theme: undefined })
  expect(() => saveSettings({ sound: true, theme: 'dark' })).not.toThrow()
})
