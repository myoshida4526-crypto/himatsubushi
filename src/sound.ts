import { loadSettings } from './storage/settings.ts'

// 音の素材ファイルは使わず、その場で合成する。[周波数Hz, 開始秒]
const SOUNDS = {
  tap: [[660, 0]],
  pour: [[330, 0], [392, 0.07], [466, 0.14]],
  done: [[784, 0], [1047, 0.1]],
  wrong: [[330, 0], [262, 0.12]],
  clear: [[523, 0], [659, 0.12], [784, 0.24]],
  medal: [[784, 0], [988, 0.1], [1175, 0.2], [1568, 0.32]],
} as const

let context: AudioContext | undefined

/** 効果音がONのときだけ鳴らす。鳴らせない環境では何もしない */
export function playSound(name: keyof typeof SOUNDS, delaySeconds = 0) {
  if (!loadSettings().sound) return
  try {
    const audio = (context ??= new AudioContext())
    void audio.resume()
    for (const [frequency, delay] of SOUNDS[name]) {
      const start = audio.currentTime + delaySeconds + delay
      const gain = audio.createGain()
      gain.gain.setValueAtTime(0.12, start)
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25)
      gain.connect(audio.destination)
      const tone = audio.createOscillator()
      tone.frequency.value = frequency
      tone.connect(gain)
      tone.start(start)
      tone.stop(start + 0.25)
    }
  } catch {
    // 音が出なくても遊べる。
  }
}
