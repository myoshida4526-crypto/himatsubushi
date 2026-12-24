const pad = (n: number) => String(n).padStart(2, '0')

export function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}分${pad(seconds % 60)}秒`
  return `${Math.floor(minutes / 60)}時間${pad(minutes % 60)}分`
}
