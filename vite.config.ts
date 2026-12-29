import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'
import { quizBankPlugin } from './scripts/quiz-bank-plugin.ts'

// GitHub Pages の公開先パス。リポジトリ名を変えるときはここも変える。
const base = '/himatsubushi/'

export default defineConfig({
  base,
  plugins: [
    quizBankPlugin(),
    VitePWA({
      // 遊んでいる途中で勝手に再読み込みしないよう、更新は利用者の操作で適用する。
      registerType: 'prompt',
      manifest: {
        id: base,
        start_url: base,
        scope: base,
        name: 'ひまつぶし',
        short_name: 'ひまつぶし',
        description: '気軽に暇をつぶすためのミニゲーム集',
        lang: 'ja',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f7f1e6',
        theme_color: '#f7f1e6',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css,svg,png,webp,json,webmanifest}'],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: { include: ['tests/unit/**/*.test.ts'] },
})
