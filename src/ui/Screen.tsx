import type { ComponentChildren } from 'preact'

export function Screen({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <main class="screen">
      <header>
        <a class="back" href="#/" aria-label="ホームへ戻る">‹ ホーム</a>
        <h1>{title}</h1>
      </header>
      {children}
    </main>
  )
}
