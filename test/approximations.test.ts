import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  API,
  ApproximationError,
  type CompilerOptions,
  ModuleKind,
  ScriptTarget,
} from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/basic/', import.meta.url))
const versions = ['4.9', '5.0', '5.9', '6.0', '7.0', '7.1'] as const

const openAPI = (
  version: (typeof versions)[number],
  options: { approximation?: 'allow' | 'error' } = {},
) => new API({ cwd: fixture, typescript: `typescript-${version}`, ...options })

describe('approximations', () => {
  it.each([
    ['4.9', ['es2022', 'dom']],
    ['5.0', ['es2023', 'dom']],
    ['5.9', ['es2024', 'dom']],
    ['6.0', ['es2025', 'dom']],
    ['7.0', ['es2025', 'dom']],
  ] as const)('replaces a lib that TypeScript %s lacks with %j', (version, applied) => {
    using api = openAPI(version)
    using program = api.createProgram(['a.ts'], { lib: ['es2026', 'dom'] })
    expect(api.bridge.approximationsOf(program)).toContainEqual({
      option: 'lib',
      source: 'explicit',
      requested: ['es2026', 'dom'],
      applied,
    })
    expect(program.getProgramDiagnostics()).toEqual([])
    expect(program.getSourceFileNames()).toContainEqual(expect.stringContaining('lib.dom.d.ts'))
    using strictApi = openAPI(version, { approximation: 'error' })
    expect(() => strictApi.createProgram(['a.ts'], { lib: ['es2026'] })).toThrow(ApproximationError)
  })

  it.each(
    versions.flatMap((version) =>
      [{ locale: 'ja' }, { ignoreConfig: true }].map((options) => [version, options] as const),
    ),
  )('takes command-line options on TypeScript %s without an error: %j', (version, options) => {
    using api = openAPI(version)
    using program = api.createProgram(['a.ts'], options)
    expect(program.getProgramDiagnostics()).toEqual([])
    const dropped = Object.entries(options).map(([option, requested]) => ({
      option,
      source: 'explicit',
      requested,
      applied: undefined,
    }))
    const explicit = api.bridge
      .approximationsOf(program)
      .filter(({ source }) => source === 'explicit')
    // 4.9 and 5.0 know `locale` and accept it anywhere.
    const accepted = version === '7.1' || ('locale' in options && /^(4\.9|5\.0)$/.test(version))
    expect(explicit).toEqual(accepted ? [] : dropped)
  })

  // 7.1 accepts these with its bundler resolution, which 5.x does not offer for CommonJS.
  const exportsOptions = {
    customConditions: ['custom'],
    resolvePackageJsonExports: true,
    resolvePackageJsonImports: true,
  }

  it.each(versions)(
    'reports no error for options of bundler resolution next to CommonJS on TypeScript %s',
    (version) => {
      using api = openAPI(version)
      using program = api.createProgram(['a.ts'], {
        module: ModuleKind.CommonJS,
        ...exportsOptions,
      })
      expect(program.getProgramDiagnostics()).toEqual([])
      const explicit = api.bridge
        .approximationsOf(program)
        .filter(({ source }) => source === 'explicit')
      expect(explicit).toEqual(
        version.startsWith('4.') || version.startsWith('5.')
          ? Object.entries(exportsOptions).map(([option, requested]) => ({
              option,
              source: 'explicit',
              requested,
              applied: undefined,
            }))
          : [],
      )
    },
  )

  it('takes every lib natively on TypeScript 7.1', () => {
    using api = openAPI('7.1')
    using program = api.createProgram(['a.ts'], { lib: ['es2026', 'dom'] })
    expect(api.bridge.approximationsOf(program)).toEqual([])
  })

  it('lists every 7.1 default that TypeScript 4.9 cannot take', () => {
    using api = openAPI('4.9')
    using program = api.createProgram(['a.ts'], {})
    expect(api.bridge.approximationsOf(program)).toEqual([
      { option: 'target', source: 'default', requested: 'es2026', applied: 'es2022' },
      { option: 'moduleResolution', source: 'default', requested: 'bundler', applied: 'node' },
      {
        option: 'noUncheckedSideEffectImports',
        source: 'default',
        requested: true,
        applied: undefined,
      },
      { option: 'libReplacement', source: 'default', requested: false, applied: undefined },
      { option: 'stableTypeOrdering', source: 'default', requested: true, applied: undefined },
    ])
  })

  it('lists the 7.1 defaults that TypeScript 5.9 and 6.0 cannot take', () => {
    // 5.9 knows targets up to es2024 and has no stableTypeOrdering; 6.0 knows es2025.
    const approximationsOn = (version: '5.9' | '6.0') => {
      using api = openAPI(version)
      using program = api.createProgram(['a.ts'], {})
      return api.bridge.approximationsOf(program)
    }
    expect(approximationsOn('5.9')).toEqual([
      { option: 'target', source: 'default', requested: 'es2026', applied: 'es2024' },
      { option: 'stableTypeOrdering', source: 'default', requested: true, applied: undefined },
    ])
    expect(approximationsOn('6.0')).toEqual([
      { option: 'target', source: 'default', requested: 'es2026', applied: 'es2025' },
    ])
  })

  it('passes TypeScript 7.0 only the options and values it accepts', () => {
    using api = openAPI('7.0')
    using program = api.createProgram(['a.ts'], {})
    const codes = program.getProgramDiagnostics().map(({ code }) => code)
    // 5023: unknown compiler option, 6046: invalid option value.
    expect(codes).not.toContain(5023)
    expect(codes).not.toContain(6046)
  })

  it.each(versions)(
    'reports the incremental error for a program without a config file on TypeScript %s',
    (version) => {
      using api = openAPI(version)
      using program = api.createProgram(['a.ts'], { incremental: true })
      const codes = program.getProgramDiagnostics().map(({ code }) => code)
      // 5074: incremental needs a config file or tsBuildInfoFile.
      expect(codes).toContain(5074)
      // Exactly one: a native TS5074 next to the bridge's own would be a duplicate.
      expect(codes.filter((code) => code === 5074)).toHaveLength(1)
    },
  )

  it('reports nothing on TypeScript 7.1, which takes the defaults natively', () => {
    using api = openAPI('7.1')
    using program = api.createProgram(['a.ts'], {})
    expect(api.bridge.approximationsOf(program)).toEqual([])
  })

  // Options TypeScript 7 still parses but no longer honors.
  const removedOptions = { esModuleInterop: false, baseUrl: '.', downlevelIteration: true }

  it.each(['7.0', '7.1'] as const)(
    'lists options that TypeScript %s removed, and keeps its own errors for them',
    (version) => {
      using api = openAPI(version)
      using program = api.createProgram(['a.ts'], removedOptions)
      const explicit = api.bridge
        .approximationsOf(program)
        .filter(({ source }) => source === 'explicit')
      expect(explicit).toEqual(
        Object.entries(removedOptions).map(([option, requested]) => ({
          option,
          source: 'explicit',
          requested,
          applied: undefined,
        })),
      )
      const codes = program.getProgramDiagnostics().map(({ code }) => code)
      // 5102: option removed, 5108: option value removed.
      expect(codes).toEqual(expect.arrayContaining([5102, 5108]))
    },
  )

  it.each(versions)('throws for an unknown option in error mode on TypeScript %s', (version) => {
    using api = openAPI(version, { approximation: 'error' })
    // 7.1 suggests `strict` for it, which must not count `strict` as unknown too.
    const options = { strict: true, strictt: true } as CompilerOptions
    expect(() => api.createProgram(['a.ts'], options)).toThrow(
      expect.objectContaining({
        approximations: [
          { option: 'strictt', source: 'explicit', requested: true, applied: undefined },
        ],
      }),
    )
  })

  it.each(['7.0', '7.1'] as const)(
    'throws for a removed option in error mode on TypeScript %s',
    (version) => {
      using api = openAPI(version, { approximation: 'error' })
      expect(() => api.createProgram(['a.ts'], { baseUrl: '.' })).toThrow(ApproximationError)
    },
  )

  it('throws for an explicit option in error mode but tolerates approximated defaults', () => {
    using api = openAPI('4.9', { approximation: 'error' })
    expect(() => api.createProgram(['a.ts'], { target: ScriptTarget.ES2026 })).toThrow(
      ApproximationError,
    )
    using program = api.createProgram(['a.ts'], { target: ScriptTarget.ES2020 })
    expect(api.bridge.approximationsOf(program).map(({ source }) => source)).not.toContain(
      'explicit',
    )
  })
})
