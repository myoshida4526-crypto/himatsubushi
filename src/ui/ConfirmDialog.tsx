import { useEffect, useRef } from 'preact/hooks'

type Props = { message: string; action: string; onConfirm: () => void; onCancel: () => void }

export function ConfirmDialog({ message, action, onConfirm, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} aria-label="確認" onCancel={(e) => { e.preventDefault(); onCancel() }}>
      <p>{message}</p>
      <div class="actions">
        <button type="button" onClick={onCancel}>やめる</button>
        <button type="button" class="primary" onClick={onConfirm}>{action}</button>
      </div>
    </dialog>
  )
}
