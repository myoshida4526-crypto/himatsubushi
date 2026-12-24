import { useEffect, useState } from 'preact/hooks'
import { useRegisterSW } from 'virtual:pwa-register/preact'
import { GAMES } from '../games.ts'

export function Home() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW()
  const offline = useOfflineStatus()
  return (
    <main class="screen home">
      <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="104" height="104" />
      <h1>ひまつぶし</h1>
      {needRefresh && (
        <div class="notice">
          <p>新しい版があります</p>
          <button type="button" class="primary" onClick={() => void updateServiceWorker()}>更新する</button>
        </div>
      )}
      {isIosBrowser() && (
        <p class="notice">
          iPhoneでは、共有ボタンの「ホーム画面に追加」で追加し、そのアイコンから遊んでください。
          ブラウザで遊んだ記録は引き継がれません。
        </p>
      )}
      <nav class="stack" aria-label="ゲーム">
        {GAMES.map((game) => <a key={game.id} class="button primary" href={`#/game/${game.id}`}>{game.name}</a>)}
      </nav>
      <nav class="actions" aria-label="その他">
        <a class="button" href="#/records">プレイ記録</a>
        <a class="button" href="#/settings">設定</a>
      </nav>
      <p class="small" data-testid="offline-status" role="status">{offline}</p>
      <footer class="small"><span>Ver.1.0</span><span>マルヨシ技興</span></footer>
    </main>
  )
}

/** iPhoneでは、ブラウザとホーム画面のアプリとで記録が別々に保存される */
function isIosBrowser() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return ios && !window.matchMedia('(display-mode: standalone)').matches
}

function useOfflineStatus() {
  const supported = 'serviceWorker' in navigator
  const [ready, setReady] = useState(false)
  useEffect(() => {
    // Service Workerは必要な資源をすべて保存し終えてから有効になる。
    if (supported) void navigator.serviceWorker.ready.then(() => setReady(true))
  }, [])
  if (!supported) return 'このブラウザではオフライン起動を利用できません'
  return ready ? 'オフラインで起動できます' : 'オフライン用に保存しています…'
}
