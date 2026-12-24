import { useEffect, useState } from 'preact/hooks'
import { useRegisterSW } from 'virtual:pwa-register/preact'

/** 第0段階の仮画面。ゲームの選択画面は第1段階以降で作る。 */
export function App() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW()
  const offline = useOfflineStatus()

  return (
    <main>
      <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="160" height="160" />
      <h1>ひまつぶし</h1>
      <p>ただいま準備中です</p>
      <p class="status" data-testid="offline-status" role="status">{offline}</p>
      {needRefresh && (
        <button type="button" onClick={() => void updateServiceWorker()}>更新する</button>
      )}
      <footer>
        <span>Ver.1.0</span>
        <span>マルヨシ技興</span>
      </footer>
    </main>
  )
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
