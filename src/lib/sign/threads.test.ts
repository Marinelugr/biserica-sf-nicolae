import { expect, it } from 'vitest'

it('semnul folosește un singur fir librsvg (altfel procesul cade pe TopHost)', async () => {
  delete process.env.RAYON_NUM_THREADS
  await import('./render.server')
  expect(process.env.RAYON_NUM_THREADS).toBe('1')
})
