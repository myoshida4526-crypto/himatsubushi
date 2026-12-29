const pad = (n: number) => String(n).padStart(2, '0')

/** 端末の時刻での「2026/12/29」 */
export function formatDate(ms: number) {
  const d = new Date(ms)
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}
export function formatDateTime(ms: number) {
  const d = new Date(ms)
  return `${formatDate(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** ファイル名に使う「20261229-0905」 */
export function fileStamp(ms: number) {
  const d = new Date(ms)
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
}
