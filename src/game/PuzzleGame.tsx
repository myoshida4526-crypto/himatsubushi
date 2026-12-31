import type { ComponentChildren } from 'preact'
import { useEffect, useReducer, useRef, useState } from 'preact/hooks'
import type { GameId } from '../games.ts'
import { playSound } from '../sound.ts'
import { clearStash, hasStash, hasStashedClear, recoverStash } from '../storage/stash.ts'
import type { Session, Store } from '../storage/store.ts'
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx'
import { Screen } from '../ui/Screen.tsx'
import { formatDuration } from './format-duration.ts'
import { GameSession } from './game-session.ts'
import { PlayTimer } from './play-timer.ts'

const AUTOSAVE_MS = 10_000

/** ゲームによって変える文言 */
const WORDS = {
  cleared: 'クリア!',
  next: '次の問題',
  back: '問題選択に戻る',
  total: (label: string) => `累計クリア数(${label})`,
  unit: '回',
  replace: (label: string) => `途中の問題(${label})は消えます。新しく始めますか?`,
  unsaved: '前のクリアをまだ記録できていません。記録を残さずに進みますか?',
  unsavedNotice: 'クリアを記録できませんでした。',
  unsavedReveal: '正解を表示したことを、まだ記録できていません。記録を残さずに進みますか?',
  unsavedRevealNotice: '正解を表示したことを記録できませんでした。',
  replaced: '別の画面でデータの復元か初期化が行われたため、この問題は記録されません。「問題選択に戻る」から始め直してください。',
  stale: '別の画面で新しい問題が始まったため、この問題は記録されません。',
}

/** パズル1種類の定義。画面の流れ・保存・計測は PuzzleGame が受け持つ */
export type PuzzleDefinition<S> = {
  gameId: GameId
  title: string
  /** 状態の形を変えたら増やす。番号が違う途中経過は再開の対象にしない */
  formatVersion: number
  /** group が同じものは、開始画面で見出しの下に横並びにし、short で表示する */
  variants: readonly { id: string; label: string; group?: string; short?: string }[]
  create: (variant: string) => S | Promise<S>
  isCleared: (state: S) => boolean
  /** クリア後に示すゲーム固有の成績(移動回数など) */
  stats?: (state: S) => { label: string; value: string }[]
  /** クリア後に「同じ問題に再挑戦」を出すか */
  replayable?: boolean
  /** 途中の操作ごとに成績を記録するゲームか。リセットを出さず、未保存の成績は確認なしに捨てない */
  scored?: boolean
  /** 「正解を見る」を出すゲームだけが持つ。表示したらその問題は終わり、クリアには数えない */
  answer?: { reveal: (state: S) => S; isRevealed: (state: S) => boolean }
  /** 結果画面から開く振り返り。見るだけで、記録には触れない */
  review?: {
    label: string
    available: (state: S) => boolean
    View: (props: { state: S; onBack: () => void }) => ComponentChildren
  }
  words?: Partial<typeof WORDS>
  /** 開始画面の選択肢を、難易度の一覧の代わりに表示する */
  Menu?: (props: { busy: boolean; choose: (variant: string) => void }) => ComponentChildren
  Board: (props: { state: S; cleared: boolean; update: (state: S) => void }) => ComponentChildren
}

type Phase = 'loading' | 'menu' | 'creating' | 'playing'
type Confirm = { message: string; action: string; run: () => void }

export function PuzzleGame<S>({ definition, store }: { definition: PuzzleDefinition<S>; store: Store }) {
  const { gameId, title, variants, scored, Board, Menu, answer, review } = definition
  const words = { ...WORDS, ...definition.words }
  const [phase, setPhase] = useState<Phase>('loading')
  const [resumable, setResumable] = useState<Session<S>>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [createFailed, setCreateFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<Confirm>()
  const [reviewing, setReviewing] = useState(false)
  const [, redraw] = useReducer<number, void>((n) => n + 1, 0)
  const session = useRef<GameSession<S> | undefined>(undefined)
  const timer = useRef(new PlayTimer())
  const active = useRef(true)
  /** 盤面を表示しているか。問題選択にいる間は時間を数えない */
  const onBoard = useRef(false)

  /** 問題選択に戻ったときに保存できず、手元に残っている問題 */
  const kept = phase === 'menu' ? session.current : undefined
  const unfinished = kept && !kept.cleared ? kept : undefined
  const resumeTarget = unfinished?.saved ?? (kept ? undefined : resumable)

  const groups = [...new Set(variants.map((v) => v.group))]
  const labelOf = (id: string) => variants.find((v) => v.id === id)?.label ?? ''
  const resumeLabel = ({ variant, replay }: Session<S>) => `${labelOf(variant)}${replay ? '・再挑戦' : ''}`

  /** 前回の控えを取り込み、再開できる問題を読み込む */
  async function load() {
    try {
      await recoverStash(store, gameId)
      const saved = await store.session<S>(gameId)
      const found = saved && !saved.cleared && saved.formatVersion === definition.formatVersion ? saved : undefined
      setResumable(found)
      setLoadFailed(false)
      return { ok: true, found }
    } catch {
      setLoadFailed(true)
      return { ok: false, found: undefined }
    }
  }

  async function flush() {
    await session.current?.flush()
    if (active.current) redraw()
  }

  useEffect(() => {
    active.current = true
    void load().then(() => setPhase('menu'))

    const leave = () => { session.current?.stash(); void flush() }
    const syncTimer = () => {
      if (!document.hidden && onBoard.current && session.current && !session.current.cleared) timer.current.resume()
      else timer.current.pause()
      if (document.hidden) leave()
    }
    document.addEventListener('visibilitychange', syncTimer)
    window.addEventListener('pagehide', leave)
    const interval = setInterval(() => void flush(), AUTOSAVE_MS)
    return () => {
      active.current = false
      document.removeEventListener('visibilitychange', syncTimer)
      window.removeEventListener('pagehide', leave)
      clearInterval(interval)
      timer.current.pause()
      leave()
    }
  }, [])

  function open(saved: Session<S>, started: boolean) {
    // 保存できないまま残っていた前の問題は、ここで手放す(確認済み)。控えから復活させない。
    session.current?.abandon()
    timer.current = new PlayTimer(saved.playMs)
    session.current = new GameSession(store, saved, timer.current, definition.isCleared, started, answer?.isRevealed)
    setLoadFailed(false)
    show(session.current)
  }

  function show(target: GameSession<S>) {
    onBoard.current = true
    setReviewing(false)
    if (!target.cleared && !document.hidden) timer.current.resume()
    setPhase('playing')
    redraw()
    window.scrollTo(0, 0)
    // 新しい問題の開始と、前回記録できていなかったクリアを、ここで保存する。
    void flush()
  }

  async function start(variant: string) {
    setCreateFailed(false)
    setPhase('creating')
    let initial: S
    try {
      initial = await definition.create(variant)
    } catch {
      if (!active.current) return
      setCreateFailed(true)
      setPhase('menu')
      return
    }
    // 作成中にホームへ戻っていたら、前の途中経過を残したまま何もしない。
    if (!active.current) return
    // 端末の空き容量が減っても消されにくくなるよう頼む(断られても遊べる)。
    void navigator.storage?.persist?.().catch(() => {})
    setResumable(undefined)
    open({
      gameId, puzzleId: crypto.randomUUID(), formatVersion: definition.formatVersion, variant,
      initial, state: initial, playMs: 0, cleared: false,
    }, false)
  }

  function update(state: S) {
    const current = session.current
    if (!current || current.cleared) return
    void current.update(state).then(() => { if (active.current) redraw() })
    if (current.cleared && !current.revealed) playSound('clear')
    redraw()
  }

  /** 正解を表示して、この問題を終える */
  function revealAnswer() {
    if (!session.current || !answer) return
    update(answer.reveal(session.current.state))
    window.scrollTo(0, 0)
  }

  /** 保存が終わるまでの間、ボタンの二度押しを防ぐ */
  async function whileBusy(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    await work()
    if (active.current) setBusy(false)
  }

  const askWithoutRecord = (onAccept: () => void, revealed = false) => setConfirm({
    message: revealed ? words.unsavedReveal : words.unsaved,
    action: '記録せずに進む', run: onAccept,
  })

  /** 途中経過を保存して、問題選択に戻る */
  const backToMenu = (current: GameSession<S>) => whileBusy(() => toMenu(current))
  async function toMenu(current: GameSession<S>) {
    timer.current.pause()
    onBoard.current = false
    await flush()
    if (!active.current) return
    // 保存できなかった問題は、失わないよう手元に残し、自動保存で再試行を続ける。
    if (!current.failed && (await load()).ok) session.current = undefined
    if (!active.current) return
    setPhase('menu')
    window.scrollTo(0, 0)
  }

  const choose = (variant: string) => whileBusy(async () => {
    let found = kept ? unfinished?.saved : resumable
    if (kept) {
      await flush()
      if (!active.current) return
      if (kept.unsavedClear || (scored && kept.failed)) return askWithoutRecord(() => { kept.abandon(); void start(variant) }, kept.revealed)
      if (!kept.failed) session.current = undefined
    }
    if (!session.current) {
      // 開いている間に別の画面で始めた問題や、復元した問題を、確認なしに置き換えない。
      const loaded = await load()
      if (!active.current) return
      if (!loaded.ok && (scored ? hasStash : hasStashedClear)(gameId)) {
        return askWithoutRecord(() => { clearStash(gameId); void start(variant) })
      }
      if (loaded.ok) found = loaded.found
    }
    if (!found) return void start(variant)
    setConfirm({
      message: words.replace(resumeLabel(found)),
      action: '新しく始める', run: () => void start(variant),
    })
  })

  /** クリアの記録が終わったことを確かめてから、次の問題や再挑戦へ進む */
  const proceed = (current: GameSession<S>, go: () => void) => whileBusy(async () => {
    await flush()
    if (!active.current) return
    if (current.unsavedClear) return askWithoutRecord(() => { current.abandon(); go() }, current.revealed)
    // 復元か初期化の後は、復元した途中の問題を置き換えないよう、問題選択から選び直してもらう。
    const replaced = await store.replacedSince(current.epoch)
    if (!active.current) return
    if (replaced) return toMenu(current)
    go()
  })

  /** 同じ初期配置から、移動回数・時間・履歴を白紙にして始める */
  const replay = ({ saved }: GameSession<S>) => open({
    ...saved, puzzleId: crypto.randomUUID(), state: saved.initial, playMs: 0, cleared: false, replay: true,
  }, false)

  const current = phase === 'playing' ? session.current : undefined
  const clearCard = useRef<HTMLElement>(null)
  const result = current?.result
  /** この画面か別の画面で正解を表示したため、クリアに数えない */
  const revealed = !!current?.cleared && (current.revealed || (!!result && result.status !== 'stale' && !!result.revealed))
  const reviewed = current?.cleared && reviewing ? current : undefined
  useEffect(() => {
    // 盤面が大きいと結果が画面の外に出るため、続けて遊べる位置まで送る。
    // 記録が終わると累計の行が増えるため、そのときも送り直す。
    // 正解を表示したときは、盤面を見てもらうため送らない。
    if (current?.cleared && !current.revealed) clearCard.current?.scrollIntoView({ block: 'end' })
  }, [current?.cleared, current?.result, current?.failed, reviewing])
  return (
    <Screen title={current ? `${title} ${labelOf(current.saved.variant)}` : title}>
      {(current ? current.failed && !current.cleared : loadFailed || kept?.unsavedClear || unfinished?.failed) && (
        <p class="notice" role="alert">
          記録を保存できませんでした。このまま遊べますが、続きや記録が残らないことがあります。
        </p>
      )}
      {phase === 'menu' && createFailed && (
        <p class="notice" role="alert">問題を作れませんでした。もう一度お試しください。</p>
      )}
      {result?.status === 'stale' && (
        <p class="notice" role="alert">{result.replaced ? words.replaced : words.stale}</p>
      )}

      {phase === 'menu' && (
        <div class="stack">
          {resumeTarget && (
            <button
              type="button" class="primary" disabled={busy}
              onClick={() => (unfinished ? show(unfinished) : open(resumeTarget, true))}
            >
              続きから({resumeLabel(resumeTarget)})
            </button>
          )}
          {Menu ? <Menu busy={busy} choose={(id) => void choose(id)} /> : groups.map((group) => {
            const buttons = variants.filter((v) => v.group === group).map(({ id, label, short }) => (
              <button key={id} type="button" aria-label={label} disabled={busy} onClick={() => void choose(id)}>
                {short ?? label}
              </button>
            ))
            return group ? (
              <section key={group} class="level-group"><h2>{group}</h2><div class="actions">{buttons}</div></section>
            ) : buttons
          })}
        </div>
      )}
      {phase === 'creating' && <p role="status">問題を作っています…</p>}

      {reviewed && review && <review.View state={reviewed.state} onBack={() => setReviewing(false)} />}
      {current && !reviewed && (
        <>
          <Board key={current.saved.puzzleId} state={current.state} cleared={current.cleared} update={update} />
          {current.cleared ? (
            <section ref={clearCard} class="card clear" aria-label={revealed ? '正解の表示' : 'クリア'}>
              <h2>{revealed ? '正解を表示しました' : words.cleared}{current.saved.replay && '(再挑戦)'}</h2>
              {revealed && <p class="small">この問題はクリアに数えません</p>}
              <dl>
                {definition.stats?.(current.state).map(({ label, value }) => (
                  <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                ))}
                <div><dt>プレイ時間</dt><dd>{formatDuration(current.playMs)}</dd></div>
                {!revealed && !current.unsavedClear && result && result.status !== 'stale' && (
                  <div><dt>{words.total(labelOf(current.saved.variant))}</dt><dd>{result.variantCount}{words.unit}</dd></div>
                )}
              </dl>
              {current.unsavedClear && current.failed && (
                <div class="notice stack" role="alert">
                  <p>{revealed ? words.unsavedRevealNotice : words.unsavedNotice}</p>
                  <button type="button" disabled={busy} onClick={() => void whileBusy(flush)}>もう一度保存する</button>
                </div>
              )}
              <div class={definition.replayable ? 'stack paired' : 'stack'}>
                {review?.available(current.state) && (
                  <button type="button" onClick={() => setReviewing(true)}>{review.label}</button>
                )}
                <button
                  type="button" class="primary" disabled={busy}
                  onClick={() => void proceed(current, () => void start(current.saved.variant))}
                >
                  {words.next}
                </button>
                {definition.replayable && (
                  <button type="button" disabled={busy} onClick={() => void proceed(current, () => replay(current))}>
                    同じ問題に再挑戦
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => void backToMenu(current)}>{words.back}</button>
                <a class="button" href="#/">ホームに戻る</a>
              </div>
            </section>
          ) : (
            <div class={answer ? 'actions compact' : 'actions'}>
              {!scored && (
                <button
                  type="button"
                  onClick={() => setConfirm({
                    message: 'この問題を最初の状態に戻しますか?', action: '最初に戻す',
                    run: () => update(current.saved.initial),
                  })}
                >
                  リセット
                </button>
              )}
              {answer && (
                <button
                  type="button"
                  onClick={() => setConfirm({
                    message: '正解を表示すると、この問題はクリア扱いになりません。', action: '正解を表示する',
                    run: revealAnswer,
                  })}
                >
                  正解を見る
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => void backToMenu(current)}>{words.back}</button>
            </div>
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
