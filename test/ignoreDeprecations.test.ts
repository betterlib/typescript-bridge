import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { API } from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/basic/', import.meta.url))

describe('ignoreDeprecations set to a later version', () => {
  it.each(['5.0', '5.9'])(
    'is replaced by a value TypeScript %s accepts without an error',
    (version) => {
      using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
      using program = api.createProgram(['a.ts'], { ignoreDeprecations: '6.0' })
      expect(program.getProgramDiagnostics()).toEqual([])
      expect(api.bridge.approximationsOf(program)).toContainEqual({
        option: 'ignoreDeprecations',
        source: 'explicit',
        requested: '6.0',
        applied: '5.0',
      })
    },
  )
})
