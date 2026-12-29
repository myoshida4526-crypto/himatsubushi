import type { ComponentChildren } from 'preact'

export function Screen({ title, back, children }: {
  title: string
  /** ホーム以外へ戻る画面で指定する */
  back?: { href: string; label: string }
  children: ComponentChildren
}) {
  return (
    <main class="screen">
      <header>
        <a class="back" href={back?.href ?? '#/'} aria-label={`${back?.label ?? 'ホーム'}へ戻る`}>‹ {back?.label ?? 'ホーム'}</a>
        <h1>{title}</h1>
      </header>
      {children}
    </main>
  )
}
