import type { Theme } from '../storage/settings.ts'

const media = window.matchMedia('(prefers-color-scheme: dark)')

export const deviceTheme = (): Theme => (media.matches ? 'dark' : 'light')

export function applyTheme(theme: Theme | undefined) {
  if (theme) document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
  // 端末の上端の色も画面に合わせる。
  const background = getComputedStyle(document.documentElement).backgroundColor
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background)
}

/** 明暗を選んでいない間は、端末側の切り替えに追従する */
export function watchDeviceTheme(current: () => Theme | undefined) {
  media.addEventListener('change', () => applyTheme(current()))
}
