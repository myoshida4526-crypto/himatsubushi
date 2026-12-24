import type { Page } from '@playwright/test'

export const HARNESS_URL = 'http://localhost:4174/'

export const tap = (page: Page, times = 1) => page.getByRole('button', { name: '押す' }).click({ clickCount: times })
export const taps = (page: Page) => page.getByTestId('taps')
export const read = <T>(page: Page, name: 'records' | 'sessions') => page.evaluate(async (name) => {
  const db = await new Promise<IDBDatabase>((ok, ng) => {
    const r = indexedDB.open('himatsubushi'); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error)
  })
  const value = await new Promise<unknown>((ok) => {
    const r = db.transaction(name).objectStore(name).get('sudoku'); r.onsuccess = () => ok(r.result)
  })
  db.close()
  return value
}, name) as Promise<T>
export const totals = async (page: Page) => {
  const { count, byVariant } = await read<{ count: number; byVariant: Record<string, number> }>(page, 'records')
  return { count, byVariant }
}
export const savedState = async (page: Page) => (await read<{ state: number }>(page, 'sessions')).state
