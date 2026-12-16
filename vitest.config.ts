import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['phase0/**/*.test.ts', 'src/**/*.test.ts'],
  },
})
