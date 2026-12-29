import { createPuzzle, type Level } from './generator.ts'

addEventListener('message', ({ data }: MessageEvent<Level>) => {
  try {
    postMessage(createPuzzle(data))
  } catch {
    postMessage(undefined)
  }
})
