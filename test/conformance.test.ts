import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  API,
  type CompilerOptions,
  type Diagnostic,
  fileNameToDocumentURI,
  ModuleKind,
  NewLineKind,
} from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/basic/', import.meta.url))
const versions = ['4.9', '5.0', '5.9', '6.0', '7.0', '7.1'] as const

const openAPI = (version: (typeof versions)[number]) =>
  new API({ cwd: fixture, typescript: `typescript-${version}` })

// Each TypeScript's own command line is the oracle for what a tsconfig project reports.
const tscErrors = (version: (typeof versions)[number]) => {
  const tsc = fileURLToPath(
    new URL(`../node_modules/typescript-${version}/bin/tsc`, import.meta.url),
  )
  const output = (() => {
    try {
      return execFileSync(
        process.execPath,
        [tsc, '-p', 'tsconfig.json', '--noEmit', '--pretty', 'false'],
        {
          cwd: fixture,
          encoding: 'utf8',
        },
      )
    } catch (error) {
      return (error as { stdout: string }).stdout
    }
  })()
  return [...output.matchAll(/^(.+)\((\d+),(\d+)\): error TS(\d+):/gm)].map(
    ([, file, line, column, code]) => `${file}:${line}:${column} TS${code}`,
  )
}

const located = (diagnostics: readonly Diagnostic[]) =>
  diagnostics.map(
    ({ fileName, startPosition, code }) =>
      `${fileName?.slice(fileName.lastIndexOf('/') + 1)}:${(startPosition?.line ?? -1) + 1}:${(startPosition?.character ?? -1) + 1} TS${code}`,
  )

describe.each(versions)('TypeScript %s', (version) => {
  it('reports what its own tsc reports for a tsconfig project', () => {
    using api = openAPI(version)
    const { fileNames, options } = api.parseConfigFile('tsconfig.json')
    using program = api.createProgram(fileNames, options)
    const reported = [
      ...program.getProgramDiagnostics(),
      ...program.getSyntacticDiagnostics(),
      ...program.getSemanticDiagnostics(),
    ]
    expect(located(reported).sort()).toEqual(tscErrors(version).sort())
    expect(api.bridge.approximationsOf(program)).toEqual([])
  })

  it('applies the strict 7.1 default to options passed directly', () => {
    using api = openAPI(version)
    using program = api.createProgram(['a.ts'], { skipLibCheck: true })
    const codes = program.getSemanticDiagnostics().map(({ code }) => code)
    // 7006 (implicit any) only appears when `strict` reached the backend.
    expect(codes).toEqual(expect.arrayContaining([2322, 7006]))
  })

  const perFileMethods = [
    'getSyntacticDiagnostics',
    'getSemanticDiagnostics',
    'getSuggestionDiagnostics',
    'getDeclarationDiagnostics',
  ] as const

  it.each(perFileMethods)('answers %s for one file, a list or a URI', (method) => {
    using api = openAPI(version)
    using program = api.createProgram(['a.ts'], { declaration: true, skipLibCheck: true })
    const aFile = `${api.getCurrentDirectory()}/a.ts`
    const whole = program[method]().filter(({ fileName }) => fileName === aFile)
    expect(program[method]('a.ts')).toEqual(whole)
    expect(program[method]([{ uri: fileNameToDocumentURI(aFile) }])).toEqual(whole)
  })

  it.each(perFileMethods)('throws from %s for a file outside the program', (method) => {
    using api = openAPI(version)
    using program = api.createProgram(['a.ts'], {})
    expect(() => program[method]('nope.ts')).toThrow(/source file not found/)
  })

  const methodsAfterDispose = [
    'getCompilerOptions',
    'getRootFileNames',
    'getSourceFileNames',
    'getSyntacticDiagnostics',
    'getSemanticDiagnostics',
    'getSuggestionDiagnostics',
    'getDeclarationDiagnostics',
    'getProgramDiagnostics',
    'getGlobalDiagnostics',
    'getConfigFileParsingDiagnostics',
  ] as const

  it('fails every call but getCurrentDirectory on a disposed program', () => {
    using api = openAPI(version)
    const program = api.createProgram(['a.ts'], {})
    program.dispose()
    program.dispose()
    for (const method of methodsAfterDispose) {
      expect(() => program[method](), method).toThrow('This program has been disposed.')
    }
    expect(program.getCurrentDirectory()).toBe(api.getCurrentDirectory())
  })

  it('disposes the programs that are still alive when the API closes', () => {
    const api = openAPI(version)
    const program = api.createProgram(['a.ts'], {})
    api.close()
    for (const method of methodsAfterDispose) {
      expect(() => program[method](), method).toThrow('This program has been disposed.')
    }
    expect(() => program.dispose()).not.toThrow()
    expect(() => api.createProgram(['a.ts'], {})).toThrow('This API has been disposed.')
    expect(() => api.parseConfigFile('tsconfig.json')).toThrow('This API has been disposed.')
  })

  it('reports the 7.1 defaults it filled in from getCompilerOptions', () => {
    using api = openAPI(version)
    using program = api.createProgram(['a.ts'], { noEmit: true })
    // Values every supported version takes as they are, so no approximation changes them.
    expect(program.getCompilerOptions()).toMatchObject({
      noEmit: true,
      strict: true,
      module: ModuleKind.ES2022,
      newLine: NewLineKind.LF,
      types: [],
    })
  })

  it('keeps the native defaults of tsconfig options through a spread copy', () => {
    using api = openAPI(version)
    const { fileNames, options } = api.parseConfigFile('tsconfig.json')
    using program = api.createProgram(fileNames, { ...options, noEmit: true })
    // The fixture sets `strict: false` and no target, so nothing may be filled in or replaced.
    expect(program.getCompilerOptions()).toMatchObject({ strict: false, noEmit: true })
    expect(program.getCompilerOptions().target).toBeUndefined()
    expect(api.bridge.approximationsOf(program)).toEqual([])
  })

  it('fills in the 7.1 defaults with defaults: latest, without overwriting set options', () => {
    using api = new API({ cwd: fixture, typescript: `typescript-${version}`, defaults: 'latest' })
    const { fileNames, options } = api.parseConfigFile('tsconfig.json')
    using program = api.createProgram(fileNames, options)
    expect(program.getCompilerOptions()).toMatchObject({ strict: false, newLine: NewLineKind.LF })
  })

  it('leaves unset options unset with defaults: native', () => {
    using api = new API({ cwd: fixture, typescript: `typescript-${version}`, defaults: 'native' })
    using program = api.createProgram(['a.ts'], {})
    expect(program.getCompilerOptions()).not.toHaveProperty('strict')
    expect(api.bridge.approximationsOf(program)).toEqual([])
  })

  it('reports the config file of options from parseConfigFile', () => {
    using api = openAPI(version)
    const { fileNames, options } = api.parseConfigFile('tsconfig.json')
    using program = api.createProgram(fileNames, options)
    expect(program.getCompilerOptions().configFilePath).toBe(
      `${api.getCurrentDirectory()}/tsconfig.json`,
    )
  })

  it('rejects an enum value that is not in the enum', () => {
    using api = openAPI(version)
    const options = { target: 'banana' } as unknown as CompilerOptions
    expect(() => api.createProgram(['a.ts'], options)).toThrow(
      "Invalid value for compiler option 'target': 'banana'. Use the ScriptTarget enum.",
    )
  })

  it.each([
    [{ strict: 'yes' }, ["'strict' requires a value of type boolean."]],
    [{ types: 'node' }, ["'types' requires a value of type Array."]],
    [{ types: ['node', 1] }, ["'types' requires a value of type string."]],
    [{ outDir: 5 }, ["'outDir' requires a value of type string."]],
    [{ strict: {} }, ["'strict' requires a value of type boolean."]],
    [{ paths: ['x'] }, ["'paths' requires a value of type object."]],
    [
      { strict: 'yes', outDir: 5 },
      ["'strict' requires a value of type boolean.", "'outDir' requires a value of type string."],
    ],
  ])('rejects options of the wrong type: %j', (invalid, messages) => {
    using api = openAPI(version)
    const create = (options: object) => api.createProgram(['a.ts'], options)
    // Accepted values of the same options come first, as backends remember what they asked about.
    create({ strict: true, types: [], outDir: 'out', paths: {} }).dispose()
    create({ strict: null, outDir: null }).dispose()
    for (const _attempt of ['first', 'second']) {
      expect(() => create(invalid)).toThrow(TypeError)
      for (const message of messages) {
        expect(() => create(invalid)).toThrow(`Compiler option ${message}`)
      }
    }
    using program = create({ strict: null, outDir: null })
    expect(program.getProgramDiagnostics()).toEqual([])
  })

  it('reports option errors without a location, as TypeScript 7.1 does', () => {
    using api = openAPI(version)
    // Rejected by every version: 4.9 needs amd or system modules, 7.x removed the option.
    using program = api.createProgram(['a.ts'], { outFile: 'out.js' })
    const diagnostics = program.getProgramDiagnostics()
    expect(diagnostics.length).toBeGreaterThan(0)
    for (const { fileName, pos, end } of diagnostics) {
      expect({ fileName, pos, end }).toEqual({ fileName: undefined, pos: -1, end: -1 })
    }
  })
})
