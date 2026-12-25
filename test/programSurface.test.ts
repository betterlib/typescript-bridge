import childProcess, { type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { features as asyncFeatures } from '../src/async'
import {
  API,
  type Checker,
  type Diagnostic,
  type Feature,
  features,
  findTypeScriptInstallations,
  UnavailableError,
  UnsupportedTypeScriptError,
} from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/surface/', import.meta.url))
const versions = ['4.9', '5.9', '6.0', '7.0', '7.1'] as const
type Version = (typeof versions)[number]

const openAPI = (version: Version) => new API({ cwd: fixture, typescript: `typescript-${version}` })

const located = (diagnostics: readonly Diagnostic[]) =>
  diagnostics
    .map(
      ({ fileName, startPosition, code }) =>
        `${fileName?.slice(fileName.lastIndexOf('/') + 1)}:${(startPosition?.line ?? -1) + 1}:${(startPosition?.character ?? -1) + 1} TS${code}`,
    )
    .sort()

/** What every Program method answers for the fixture, comparable across versions. */
const describeProgram = (version: Version) => {
  using api = openAPI(version)
  const { fileNames, options } = api.parseConfigFile('tsconfig.json')
  using program = api.createProgram(fileNames, options)
  // Without the default library, the global types are missing.
  using withoutLib = api.createProgram(['b.ts'], { noLib: true, types: [] })
  const inFixture = (fileName: string) => fileName.startsWith(api.getCurrentDirectory())
  return {
    currentDirectory: program.getCurrentDirectory(),
    rootFileNames: program.getRootFileNames(),
    sourceFileNames: program.getSourceFileNames().filter(inFixture),
    // The bundled lib files get suggestions of their own, which differ between versions.
    suggestion: located(program.getSuggestionDiagnostics(['a.ts', 'b.ts'])),
    declaration: located(program.getDeclarationDiagnostics()),
    declarationOfB: located(program.getDeclarationDiagnostics('b.ts')),
    global: located(withoutLib.getGlobalDiagnostics()),
    configFileParsing: located(program.getConfigFileParsingDiagnostics()),
  }
}

const reference = describeProgram('7.1')

describe('Program', () => {
  it('gets every kind of diagnostic from TypeScript 7.1', () => {
    expect(reference.suggestion).not.toEqual([])
    expect(reference.declaration).not.toEqual([])
    expect(reference.global).not.toEqual([])
  })

  it.each(versions.filter((version) => version !== '7.1'))(
    'answers every method as TypeScript 7.1 does on TypeScript %s',
    (version) => {
      expect(describeProgram(version)).toEqual(reference)
    },
  )

  it.each(versions)('reports the options it was created with on TypeScript %s', (version) => {
    using api = openAPI(version)
    const { fileNames, options } = api.parseConfigFile('tsconfig.json')
    using program = api.createProgram(fileNames, options)
    expect(program.getCompilerOptions()).toMatchObject({
      strict: true,
      declaration: true,
      types: [],
      configFilePath: `${api.getCurrentDirectory()}/tsconfig.json`,
    })
  })
})

describe('features', () => {
  it('exports the feature list from the sync and async entry points', () => {
    expect(features).toContain('getSourceFile')
    expect(features).toContain('getProject')
    expect(asyncFeatures).toEqual(features)
  })
})

describe.each(versions)('capability on TypeScript %s', (version) => {
  it('throws UnavailableError from exactly the checker methods reported unavailable', () => {
    using api = openAPI(version)
    using program = api.createProgram(['a.ts'], {})
    const { checker } = program.getProject()
    for (const feature of features) {
      const capability = api.bridge.capability(feature)
      expect(['native', 'emulated', 'unavailable'], feature).toContain(capability)
      if (!feature.startsWith('checker.')) {
        // The tests of the program and config functions call each of the other features.
        const isMissing = version === '7.0' && feature === 'parseCommandLine'
        expect(capability === 'unavailable', feature).toBe(isMissing)
        continue
      }
      // Called without arguments, an available method fails, if at all, for another reason.
      const call = checker[feature.slice('checker.'.length) as keyof Checker] as () => unknown
      const thrown = (() => {
        try {
          call()
          return undefined
        } catch (error) {
          return error
        }
      })()
      expect(thrown instanceof UnavailableError, feature).toBe(capability === 'unavailable')
    }
  })

  it('rejects unknown feature names with a TypeError naming the feature', () => {
    using api = openAPI(version)
    for (const unknown of ['checker.nope', 'nope']) {
      const call = () => api.bridge.capability(unknown as Feature)
      expect(call, unknown).toThrow(TypeError)
      expect(call, unknown).toThrow(unknown)
    }
  })
})

describe('installations', () => {
  it('lists the installed TypeScript packages it can drive', () => {
    // tsdown stands in for an installed package outside the supported range.
    const found = findTypeScriptInstallations([
      'typescript-4.9',
      'typescript-7.0',
      'typescript-7.1',
      'tsdown',
      'not-installed',
    ])
    expect(found).toEqual([
      {
        kind: 'classic',
        specifier: 'typescript-4.9',
        packageName: 'typescript',
        version: expect.stringMatching(/^4\.9\./),
      },
      {
        kind: 'unstable',
        specifier: 'typescript-7.0',
        packageName: 'typescript',
        version: expect.stringMatching(/^7\.0\./),
      },
      {
        kind: 'native',
        specifier: 'typescript-7.1',
        packageName: 'typescript',
        version: expect.stringMatching(/^7\.1\./),
      },
    ])
  })

  it('refuses a version outside the supported range', () => {
    const { version } = createRequire(import.meta.url)('tsdown/package.json') as {
      version: string
    }
    const openUnsupported = () => new API({ cwd: fixture, typescript: 'tsdown' })
    expect(openUnsupported).toThrow(UnsupportedTypeScriptError)
    expect(openUnsupported).toThrow(
      expect.objectContaining({
        name: 'UnsupportedTypeScriptError',
        message: `typescript-bridge supports TypeScript >=4.9 <8, but 'tsdown' is ${version}.`,
        version,
        specifier: 'tsdown',
      }),
    )
  })
})

describe('lifecycle', () => {
  it.each(versions)('can be closed twice on TypeScript %s', (version) => {
    const api = openAPI(version)
    api.close()
    expect(() => api.close()).not.toThrow()
  })

  it.each(['7.0', '7.1'] as const)(
    'stops the compiler process when the API closes on TypeScript %s',
    async (version) => {
      const spawn = vi.spyOn(childProcess, 'spawn')
      // TypeScript 7.0 imports `spawn` as an ES module binding, which follows the spy only after this.
      syncBuiltinESMExports()
      try {
        const api = openAPI(version)
        api.createProgram(['a.ts'], {})
        const children = spawn.mock.results.map(({ value }) => value as ChildProcess)
        expect(children).toHaveLength(1)
        api.close()
        await Promise.all(
          children.map((child) =>
            child.exitCode !== null || child.signalCode !== null ? undefined : once(child, 'exit'),
          ),
        )
      } finally {
        spawn.mockRestore()
        syncBuiltinESMExports()
      }
    },
  )
})
