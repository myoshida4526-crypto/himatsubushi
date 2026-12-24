import { createPuzzle, type Level } from './generator.ts'

addEventListener('message', ({ data }: MessageEvent<Level>) => {
  createPuzzle(data).then((puzzle) => postMessage(puzzle), () => postMessage(undefined))
})
