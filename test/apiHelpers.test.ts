import type { FormatCodeSettings as FormatCodeSettings71 } from 'typescript-7.1/sync'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { API as AsyncAPI } from '../src/async'
import { canonicalFileName } from '../src/canonicalFileName'
import { API, CaseSensitivity, type CompilerOptions, type FormatCodeSettings } from '../src/sync'

const olderVersions = ['4.9', '5.9', '6.0', '7.0'] as const
const openAPI = (version: string) => new API({ typescript: `typescript-${version}` })
const cwd = openAPI('6.0').getCurrentDirectory()
const configFilePath = `${cwd}/src/tsconfig.json`

const typeRootsOf: CompilerOptions[] = [
  {},
  { typeRoots: [] },
  { typeRoots: ['types', './a/../b', '../c/', `${cwd}/d`] },
  { configFilePath },
  { configFilePath: 'src/tsconfig.json' },
  { configFilePath, typeRoots: ['types'] },
]
const buildInfoOf: CompilerOptions[] = [
  {},
  { incremental: true },
  { configFilePath },
  { incremental: true, configFilePath },
  { composite: true, incremental: false, configFilePath },
  { incremental: true, configFilePath: 'src/tsconfig.app.json' },
  { incremental: true, configFilePath: `${cwd}/custom.jsonc` },
  { incremental: true, configFilePath, outDir: 'out' },
  { incremental: true, configFilePath, outDir: `${cwd}/out/`, rootDir: 'src' },
  { incremental: true, configFilePath, outDir: 'out', rootDir: '.' },
  { incremental: true, configFilePath, outDir: 'out/a', rootDir: 'src/deep' },
  { incremental: true, configFilePath, outDir: 'out', tsBuildInfoFile: '../b/./info' },
  { incremental: true, tsBuildInfoFile: 'info.tsbuildinfo' },
  { tsBuildInfoFile: 'info.tsbuildinfo' },
]
const fileNames = ['C:/Some Folder/A-b_C.TS', 'İı/ß/ÀΑΣ.ts', '../X\\Y', '']

const answersOf = (version: string) => {
  using api = openAPI(version)
  return {
    // First, as TypeScript 7.1 itself cannot answer it before another call.
    caseSensitivity: api.getCaseSensitivity(),
    canonicalFileNames: fileNames.map((fileName) => api.getCanonicalFileName(fileName)),
    newLine: api.getNewLine(),
    typeRoots: typeRootsOf.map((options) => api.getEffectiveTypeRoots(options)),
    buildInfo: buildInfoOf.map((options) => api.getTsBuildInfoEmitOutputFilePath(options)),
    formatCodeSettings: api.getDefaultFormatCodeSettings(),
  }
}
const reference = answersOf('7.1')

describe('API helper methods', () => {
  it('get paths from TypeScript 7.1', () => {
    expect(reference.typeRoots[2]).toHaveLength(4)
    expect(reference.buildInfo.filter((path) => path !== undefined)).toHaveLength(10)
  })

  it.each(olderVersions)('answer on TypeScript %s as on 7.1', (version) => {
    expect(answersOf(version)).toEqual(reference)
  })

  it('return the same through the async entry', async () => {
    await using api = new AsyncAPI({ typescript: 'typescript-7.0' })
    expect({
      caseSensitivity: api.getCaseSensitivity(),
      canonicalFileNames: fileNames.map((fileName) => api.getCanonicalFileName(fileName)),
      newLine: api.getNewLine(),
      typeRoots: await Promise.all(typeRootsOf.map((o) => api.getEffectiveTypeRoots(o))),
      buildInfo: await Promise.all(buildInfoOf.map((o) => api.getTsBuildInfoEmitOutputFilePath(o))),
      formatCodeSettings: await api.getDefaultFormatCodeSettings(),
    }).toEqual(reference)
  })

  it('give out settings that can be changed without changing the defaults', () => {
    using api = openAPI('6.0')
    api.getDefaultFormatCodeSettings().tabSize = 8
    expect(api.getDefaultFormatCodeSettings().tabSize).toBe(4)
  })

  it('declare the format settings of TypeScript 7.1', () => {
    expectTypeOf<FormatCodeSettings>().toEqualTypeOf<{
      [Key in keyof FormatCodeSettings71]: FormatCodeSettings71[Key]
    }>()
  })
})

// The tests above only see the file system they run on.
it('canonicalFileName lowers case only where case does not matter', () => {
  expect(canonicalFileName('A/İß/Σ.TS', false)).toBe('a/İß/σ.ts')
  expect(canonicalFileName('A/b.TS', true)).toBe('A/b.TS')
})

it('reports case sensitivity that matches getCanonicalFileName', () => {
  using api = openAPI('6.0')
  const sensitive = api.getCaseSensitivity() === CaseSensitivity.Sensitive
  expect(api.getCanonicalFileName('A/b.TS')).toBe(sensitive ? 'A/b.TS' : 'a/b.ts')
})
