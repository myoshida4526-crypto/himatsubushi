import type { ComponentChildren } from 'preact'
import { useEffect, useReducer, useRef, useState } from 'preact/hooks'
import type { GameId } from '../games.ts'
import { playSound } from '../sound.ts'
import { recoverStash } from '../storage/stash.ts'
import type { Session, Store } from '../storage/store.ts'
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx'
import { Screen } from '../ui/Screen.tsx'
import { formatDuration } from './format-duration.ts'
import { GameSession } from './game-session.ts'
import { PlayTimer } from './play-timer.ts'

const AUTOSAVE_MS = 10_000

/** パズル1種類の定義。画面の流れ・保存・計測は PuzzleGame が受け持つ */
export type PuzzleDefinition<S> = {
  gameId: GameId
  title: string
  /** 状態の形を変えたら増やす。番号が違う途中経過は再開の対象にしない */
  formatVersion: number
  variants: readonly { id: string; label: string }[]
  create: (variant: string) => S | Promise<S>
  isCleared: (state: S) => boolean
  /** クリア後に示すゲーム固有の成績(移動回数など) */
  stats?: (state: S) => { label: string; value: string }[]
  Board: (props: { state: S; cleared: boolean; update: (state: S) => void }) => ComponentChildren
}

type Phase = 'loading' | 'menu' | 'creating' | 'playing'
type Confirm = { message: string; action: string; run: () => void }

export function PuzzleGame<S>({ definition, store }: { definition: PuzzleDefinition<S>; store: Store }) {
  const { gameId, title, variants, Board } = definition
  const [phase, setPhase] = useState<Phase>('loading')
  const [resumable, setResumable] = useState<Session<S>>()
  const [confirm, setConfirm] = useState<Confirm>()
  const [problem, setProblem] = useState<string>()
  const [, redraw] = useReducer<number, void>((n) => n + 1, 0)
  const session = useRef<GameSession<S> | undefined>(undefined)
  const timer = useRef(new PlayTimer())
  const active = useRef(true)

  const labelOf = (id: string) => variants.find((v) => v.id === id)?.label ?? ''
  const saveFailed = () => setProblem('記録を保存できませんでした。このまま遊べますが、続きや記録が残らないことがあります。')

  useEffect(() => {
    active.current = true
    recoverStash(store, gameId).then(() => store.session<S>(gameId)).then((saved) => {
      if (saved && !saved.cleared && saved.formatVersion === definition.formatVersion) setResumable(saved)
    }).catch(saveFailed).finally(() => setPhase('menu'))

    const flush = () => void session.current?.flush()
    const leave = () => { session.current?.stash(); flush() }
    const syncTimer = () => {
      if (!document.hidden && session.current && !session.current.cleared) timer.current.resume()
      else timer.current.pause()
      if (document.hidden) leave()
    }
    document.addEventListener('visibilitychange', syncTimer)
    window.addEventListener('pagehide', leave)
    const interval = setInterval(flush, AUTOSAVE_MS)
    return () => {
      active.current = false
      document.removeEventListener('visibilitychange', syncTimer)
      window.removeEventListener('pagehide', leave)
      clearInterval(interval)
      timer.current.pause()
      leave()
    }
  }, [])

  function open(saved: Session<S>) {
    timer.current = new PlayTimer(saved.playMs)
    const next = new GameSession(store, saved, timer.current, definition.isCleared, saveFailed)
    session.current = next
    if (!next.cleared && !document.hidden) timer.current.resume()
    setPhase('playing')
    window.scrollTo(0, 0)
    // 前回クリアの保存前に終わっていた場合は、ここで記録する。
    if (next.cleared) void next.flush().then(() => redraw())
  }

  async function start(variant: string) {
    setProblem(undefined)
    setPhase('creating')
    // 直前のクリアの記録が終わる前に、次の問題で上書きしない。
    await session.current?.flush()
    let initial: S
    try {
      initial = await definition.create(variant)
    } catch {
      if (!active.current) return
      setProblem('問題を作れませんでした。もう一度お試しください。')
      setPhase('menu')
      return
    }
    // 作成中にホームへ戻っていたら、前の途中経過を残したまま何もしない。
    if (!active.current) return
    const input = { gameId, puzzleId: crypto.randomUUID(), formatVersion: definition.formatVersion, variant, initial }
    let saved: Session<S>
    try {
      saved = await store.start(input)
    } catch {
      saveFailed()
      saved = { ...input, state: initial, playMs: 0, cleared: false }
    }
    // 端末の空き容量が減っても消されにくくなるよう頼む(断られても遊べる)。
    void navigator.storage?.persist?.().catch(() => {})
    setResumable(undefined)
    if (active.current) open(saved)
  }

  function update(state: S) {
    const current = session.current
    if (!current || current.cleared) return
    const saving = current.update(state)
    if (current.cleared) playSound('clear')
    redraw()
    void saving.then(() => redraw())
  }

  const ask = (next: Confirm) => setConfirm(next)
  const choose = (variant: string) => {
    if (!resumable) return void start(variant)
    ask({
      message: `途中の問題(${labelOf(resumable.variant)})は消えます。新しく始めますか?`,
      action: '新しく始める', run: () => void start(variant),
    })
  }

  const current = phase === 'playing' ? session.current : undefined
  const result = current?.result
  return (
    <Screen title={title}>
      {problem && <p class="notice" role="alert">{problem}</p>}
      {result?.status === 'stale' && (
        <p class="notice" role="alert">別の画面で新しい問題が始まったため、この問題は記録されません。</p>
      )}

      {phase === 'menu' && (
        <div class="stack">
          {resumable && (
            <button type="button" class="primary" onClick={() => open(resumable)}>
              続きから({labelOf(resumable.variant)})
            </button>
          )}
          {variants.map(({ id, label }) => (
            <button key={id} type="button" onClick={() => choose(id)}>{label}</button>
          ))}
        </div>
      )}
      {phase === 'creating' && <p role="status">問題を作っています…</p>}

      {current && (
        <>
          <Board state={current.state} cleared={current.cleared} update={update} />
          {current.cleared ? (
            <section class="card clear" aria-label="クリア">
              <h2>クリア!</h2>
              <dl>
                {definition.stats?.(current.state).map(({ label, value }) => (
                  <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                ))}
                {result && result.status !== 'stale' && (
                  <>
                    <div><dt>プレイ時間</dt><dd>{formatDuration(result.playMs)}</dd></div>
                    <div><dt>累計クリア数({labelOf(current.saved.variant)})</dt><dd>{result.variantCount}回</dd></div>
                  </>
                )}
              </dl>
              <div class="stack">
                <button type="button" class="primary" onClick={() => void start(current.saved.variant)}>次の問題</button>
                <a class="button" href="#/">ホームに戻る</a>
              </div>
            </section>
          ) : (
            <button
              type="button"
              onClick={() => ask({
                message: 'この問題を最初の状態に戻しますか?', action: '最初に戻す',
                run: () => update(current.saved.initial),
              })}
            >
              リセット
            </button>
          )}
        </>
      )}

      {confirm && (
        <ConfirmDialog
          message={confirm.message} action={confirm.action}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => { setConfirm(undefined); confirm.run() }}
        />
      )}
    </Screen>
  )
}
