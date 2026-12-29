import { loadSettings } from './storage/settings.ts'

// 音の素材ファイルは使わず、その場で合成する。注水の音は games/water/pour-sound.ts で作る。[周波数Hz, 開始秒]
const SOUNDS = {
  tap: [[660, 0]],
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

let stopLast: (() => void) | undefined

/** 作った波形を鳴らす。前の波形がまだ鳴っていれば、重ならないよう素早く消す */
export function playWave(make: () => Float32Array<ArrayBuffer>, sampleRate: number, delaySeconds = 0) {
  if (!loadSettings().sound) return
  try {
    const audio = (context ??= new AudioContext())
    void audio.resume()
    stopLast?.()
    const wave = make()
    const buffer = audio.createBuffer(1, wave.length, sampleRate)
    buffer.copyToChannel(wave, 0)
    const source = audio.createBufferSource()
    source.buffer = buffer
    const gain = audio.createGain()
    source.connect(gain).connect(audio.destination)
    source.start(audio.currentTime + delaySeconds)
    stopLast = () => {
      gain.gain.setTargetAtTime(0, audio.currentTime, 0.015)
      source.stop(audio.currentTime + 0.1)
    }
    source.onended = () => gain.disconnect()
  } catch {
    // 音が出なくても遊べる。
  }
}
