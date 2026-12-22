import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // TypeScript 7 backends start a compiler process per API instance.
    testTimeout: 60_000,
    isolate: false,
  },
})
