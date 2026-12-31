import { useRef, useState } from 'preact/hooks'
import { playSound } from '../../sound.ts'
import { boxOf, colOf, completedDigits, conflicts, related, rowOf } from './board.ts'
import { enter, erase, hint, isRevealed, isSolved, originOf, toggleMemo, undo, type Origin, type SudokuState } from './state.ts'
import './sudoku.css'

type Props = { state: SudokuState; cleared: boolean; update: (state: SudokuState) => void }

const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
}

/** 正解を表示した盤面の印と説明。色が見分けにくくても、印と文字の太さで区別できる */
const ORIGINS: Record<Origin, { mark: string; label: string }> = {
  given: { mark: '', label: '最初からある数字' },
  own: { mark: '○', label: '自分で正しく入れた数字' },
  hinted: { mark: '◇', label: 'ヒントで入れた数字' },
  filled: { mark: '＋', label: '正解表示で補った数字' },
  corrected: { mark: '×', label: '正解表示で直した数字' },
}

export function SudokuBoard(props: Props) {
  return isRevealed(props.state) ? <AnswerBoard state={props.state} /> : <PlayBoard {...props} />
}

const edgesOf = (size: SudokuState['size'], cell: number) => [
  colOf(size, cell) % boxOf(size).cols === 0 ? 'box-left' : '',
  rowOf(size, cell) % boxOf(size).rows === 0 ? 'box-top' : '',
]

/** 完成した正解の盤面。見るだけで、操作はできない */
function AnswerBoard({ state }: { state: SudokuState }) {
  const { size, solution, values } = state
  const origins = solution.map((_, cell) => originOf(state, cell))
  return (
    <div class="sudoku">
      <div role="group" aria-label="正解の盤面" class="board answer" style={{ '--size': size }}>
        {solution.map((digit, cell) => {
          const origin = origins[cell]
          const name = `${rowOf(size, cell) + 1}行${colOf(size, cell) + 1}列 ${digit} ${ORIGINS[origin].label}`
          return (
            <div
              key={cell} role="img" data-cell data-origin={origin}
              class={['cell', origin, ...edgesOf(size, cell)].filter(Boolean).join(' ')}
              aria-label={origin === 'corrected' ? `${name}(入れた数字は${values[cell]})` : name}
            >
              {digit}{ORIGINS[origin].mark && <small>{ORIGINS[origin].mark}</small>}
            </div>
          )
        })}
      </div>
      <ul class="legend" aria-label="数字の見分け方">
        {(Object.keys(ORIGINS) as Origin[]).filter((origin) => origins.includes(origin)).map((origin) => (
          <li key={origin}>
            <span class={`cell ${origin}`} aria-hidden="true">{solution[origins.indexOf(origin)]}<small>{ORIGINS[origin].mark}</small></span>
            {ORIGINS[origin].label}
          </li>
        ))}
      </ul>
    </div>
  )
}

function PlayBoard({ state, cleared, update }: Props) {
  const { size, givens, values, memos, hinted } = state
  const [selected, setSelected] = useState<number>()
  const [memoMode, setMemoMode] = useState(false)
  const [guide, setGuide] = useState('')
  const board = useRef<HTMLDivElement>(null)
  const box = boxOf(size)
  const digits = Array.from({ length: size }, (_, i) => i + 1)
  const clash = conflicts(size, values)
  const completed = completedDigits(size, values)
  const picked = selected === undefined ? 0 : values[selected]
  const memoOf = (cell: number) => digits.filter((d) => memos[cell] & (1 << (d - 1)))

  function select(cell: number) {
    setSelected(cell)
    setGuide('')
  }

  function apply(next: SudokuState) {
    setGuide('')
    if (next === state) return
    if (!isSolved(next)) playSound('tap') // クリア時は共通画面がクリア音を鳴らす
    update(next)
  }

  /** 書き換えられるマスを選んでいれば、そのマスに操作する */
  function edit(work: (cell: number) => SudokuState) {
    if (selected === undefined) return setGuide('先に、数字を入れるマスを選んでください')
    if (givens[selected]) return setGuide('最初からある数字は変えられません')
    apply(work(selected))
  }

  function press(digit: number) {
    if (completed.has(digit)) return setGuide(`「${digit}」はすべて置かれています`)
    if (memoMode && selected !== undefined && !givens[selected] && values[selected]) {
      return setGuide('メモは空欄に書けます。先に数字を消してください')
    }
    edit((cell) => (memoMode ? toggleMemo : enter)(state, cell, digit))
  }
  const clear = () => edit((cell) => erase(state, cell))

  function showHint() {
    if (selected === undefined || values[selected]) return setGuide('空欄を選んでからヒントを押すと、正解の数字が入ります')
    apply(hint(state, selected))
  }

  function back() {
    const last = state.history.at(-1)
    if (!last) return
    setSelected(last.cell)
    apply(undo(state))
  }

  function onKeyDown(event: KeyboardEvent) {
    if (cleared || event.ctrlKey || event.metaKey || event.altKey) return
    const arrow = ARROWS[event.key]
    const digit = Number(event.key)
    if (arrow) {
      const from = selected ?? 0
      const row = rowOf(size, from) + arrow[0]
      const col = colOf(size, from) + arrow[1]
      if (row >= 0 && row < size && col >= 0 && col < size) {
        select(row * size + col)
        board.current?.querySelectorAll<HTMLElement>('[data-cell]')[row * size + col].focus()
      }
    } else if (Number.isInteger(digit) && digit >= 1 && digit <= size) press(digit)
    else if (event.key === 'Backspace' || event.key === 'Delete') clear()
    else return
    event.preventDefault()
  }

  const classOf = (cell: number) => [
    'cell',
    givens[cell] ? 'given' : hinted[cell] ? 'hinted' : '',
    ...edgesOf(size, cell),
    cleared || selected === undefined ? ''
      : picked && values[cell] === picked ? 'same'
      : related(size, cell, selected) ? 'peer' : '',
    !cleared && cell === selected ? 'selected' : '',
    clash.has(cell) ? 'conflict' : '',
  ].filter(Boolean).join(' ')

  const nameOf = (cell: number) => {
    const memo = memoOf(cell)
    return [
      `${rowOf(size, cell) + 1}行${colOf(size, cell) + 1}列`,
      values[cell] || (memo.length ? `メモ ${memo.join(' ')}` : '空欄'),
      givens[cell] ? '初期配置' : hinted[cell] ? 'ヒント' : '',
      clash.has(cell) ? '重複' : '',
    ].filter(Boolean).join(' ')
  }

  return (
    <div class="sudoku" onKeyDown={onKeyDown}>
      <div
        ref={board} role="group" aria-label="盤面" class={cleared ? 'board solved' : 'board'}
        style={{ '--size': size, '--memo-cols': box.cols }}
      >
        {values.map((value, cell) => (
          <button
            key={cell} type="button" data-cell class={classOf(cell)} aria-label={nameOf(cell)}
            aria-pressed={cell === selected} disabled={cleared}
            tabIndex={cell === (selected ?? 0) ? 0 : -1} onClick={() => select(cell)}
          >
            {value || (memos[cell] > 0 && (
              <span class="memo">
                {digits.map((d) => <span key={d}>{memos[cell] & (1 << (d - 1)) ? d : ''}</span>)}
              </span>
            ))}
          </button>
        ))}
      </div>
      {!cleared && (
        <>
          <p class="guide" role="status">
            {guide || (clash.size > 0 ? '同じ数字が重なっています(赤いマス)' : '')}
          </p>
          <div class="digits" role="group" aria-label="数字" style={{ '--columns': size === 9 ? 5 : size }}>
            {/* disabled にするとキーボード操作の位置が失われるため、aria-disabled で示し、press で止める */}
            {digits.map((d) => (
              <button key={d} type="button" aria-disabled={completed.has(d)} onClick={() => press(d)}>{d}</button>
            ))}
          </div>
          <div class="tools" role="group" aria-label="操作">
            <button type="button" disabled={!state.history.length} onClick={back}>元に戻す</button>
            <button type="button" onClick={clear}>消す</button>
            <button type="button" aria-pressed={memoMode} onClick={() => { setMemoMode(!memoMode); setGuide('') }}>
              メモ{memoMode ? ' ON' : ''}
            </button>
            <button type="button" onClick={showHint}>ヒント</button>
          </div>
        </>
      )}
    </div>
  )
}
