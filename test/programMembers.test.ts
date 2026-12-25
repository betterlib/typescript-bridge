import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { API as AsyncAPI } from '../src/async'
import { NewLineKind } from '../src/enums'
import { programRequests } from '../src/programRequests'
import { API, type CompilerOptions, type Diagnostic, type Program } from '../src/sync'

const project = mkdtempSync(join(tmpdir(), 'typescript-bridge-program-'))
afterAll(() => rmSync(project, { recursive: true, force: true }))

const files = {
  'node_modules/typed/package.json':
    '{ "name": "typed", "version": "1.0.0", "types": "index.d.ts" }',
  'node_modules/typed/index.d.ts': "export { nested } from './nested'",
  'node_modules/typed/nested.d.ts': 'export declare const nested: number',
  'src/Main.ts': `import { nested } from 'typed'
import './ignored'
let twice = nested
let twice = nested
export default twice
export default nested
`,
  'src/ignored.ts': `export {}
// @ts-ignore
let hidden = 1
// @ts-ignore
let hidden = 2
`,
  'src/script.js': `'use strict'
function parameters(same, same) {}
var octal = 010
delete octal
`,
  'src/unchecked.ts': `// @ts-nocheck
class Twice { constructor() {} }
class Twice {}
`,
}
for (const [name, text] of Object.entries(files)) {
  mkdirSync(dirname(join(project, name)), { recursive: true })
  writeFileSync(join(project, name), text)
}

const roots = ['src/Main.ts', 'src/script.js', 'src/unchecked.ts', 'node_modules/typed/nested.d.ts']
const versions = ['4.9', '5.0', '5.9', '6.0', '7.0', '7.1'] as const
type Version = (typeof versions)[number]

const openAPI = (version: Version) => new API({ cwd: project, typescript: `typescript-${version}` })

const base = (fileName: string | undefined) => fileName?.split('/').pop()
const codes = (diagnostics: readonly Diagnostic[]) =>
  diagnostics
    .map(({ fileName, pos, end, code }) => `${base(fileName)} ${pos}-${end} TS${code}`)
    .sort()

const optionSets: Record<string, CompilerOptions> = {
  'the default library': {},
  'chosen libraries': { lib: ['lib.es2020.d.ts', 'lib.dom.d.ts'], newLine: NewLineKind.CRLF },
  'no library': { noLib: true, newLine: NewLineKind.LF },
}

const describeMembers = (version: Version, options: CompilerOptions) => {
  using api = openAPI(version)
  using program = api.createProgram(roots, { allowJs: true, noEmit: true, types: [], ...options })
  const sourceFiles = program.getSourceFileNames().map((name) => {
    const sourceFile = program.getSourceFile(name)
    if (sourceFile === undefined) throw new Error(`${name} is not in the program.`)
    return sourceFile
  })
  const describeFile = (sourceFile: (typeof sourceFiles)[number]) => ({
    name: base(sourceFile.fileName),
    isExternal: program.isSourceFileFromExternalLibrary(sourceFile),
    isDefault: program.isSourceFileDefaultLibrary(sourceFile),
    isFoundByPath: program.getSourceFileByPath(sourceFile.path) === sourceFile,
  })
  const ofProject = (name: string) => name.startsWith(api.getCurrentDirectory())
  return {
    own: sourceFiles
      .filter(({ fileName }) => ofProject(fileName))
      .map(describeFile)
      .sort((a, b) => (`${a.name}` < `${b.name}` ? -1 : 1)),
    // Which files the library consists of depends on the version.
    library: [
      ...new Set(
        sourceFiles
          .filter(({ fileName }) => !ofProject(fileName))
          .map((sourceFile) => JSON.stringify({ ...describeFile(sourceFile), name: 'lib' })),
      ),
    ],
    bindOfAll: codes(program.getBindDiagnostics()),
    bindOfOne: codes(program.getBindDiagnostics('src/Main.ts')),
    bindOfSome: codes(program.getBindDiagnostics(['src/script.js', 'src/ignored.ts'])),
    missingByPath: program.getSourceFileByPath('missing.ts'),
    canonicalFileName: program.getCanonicalFileName('C:/Some/File.ts'),
    newLine: program.getNewLine(),
    projectReferences: program.getProjectReferences(),
    configFileNames: program.getConfigFileNames(),
    configSourceFile: program.getConfigSourceFile('tsconfig.json'),
  }
}

describe.each(Object.entries(optionSets))('with %s', (_name, options) => {
  const reference = describeMembers('7.1', options)

  it('TypeScript 7.1 tells the files apart', () => {
    expect(reference.own.map(({ isExternal }) => isExternal)).toContain(true)
    expect(reference.own.map(({ isExternal }) => isExternal)).toContain(false)
    expect(reference.library).toHaveLength(options.noLib ? 0 : 1)
    expect(reference.bindOfAll.length).toBeGreaterThan(reference.bindOfOne.length)
  })

  it.each(versions.filter((version) => version !== '7.1'))(
    'the members answer as TypeScript 7.1 does on TypeScript %s',
    (version) => {
      expect(describeMembers(version, options)).toEqual(reference)
    },
  )
})

describe.each(versions)('on TypeScript %s', (version) => {
  it('takes a source file of another program', () => {
    using api = openAPI(version)
    using other = api.createProgram(['src/Main.ts'], { types: [] })
    using program = api.createProgram(['node_modules/typed/index.d.ts'], { types: [] })
    const testAll = (tested: Program) =>
      ['node_modules/typed/index.d.ts', 'src/Main.ts'].map((name) => {
        const sourceFile = other.getSourceFile(name)
        return sourceFile && tested.isSourceFileFromExternalLibrary(sourceFile)
      })
    expect(testAll(other)).toEqual([true, false])
    expect(testAll(program)).toEqual([false, false])
  })

  it('rejects a file that is not in the program', () => {
    using api = openAPI(version)
    using program = api.createProgram(['src/Main.ts'], { types: [] })
    expect(() => program.getBindDiagnostics('missing.ts')).toThrow('source file not found')
  })

  it('stays a host for formatting diagnostics once it is disposed', () => {
    using api = openAPI(version)
    const program = api.createProgram([], { noLib: true, types: [], newLine: NewLineKind.CRLF })
    const canonical = program.getCanonicalFileName('/A.ts')
    program.dispose()
    expect(program.getNewLine()).toBe('\r\n')
    expect(program.getCanonicalFileName('/A.ts')).toBe(canonical)
    expect(program.getCurrentDirectory()).toBe(api.getCurrentDirectory())
    for (const method of [...programRequests, 'getProjectReferences'] as const)
      expect(program[method] as () => unknown, method).toThrow('disposed')
  })

  it('answers with the same through the asynchronous API', async () => {
    const options = { types: [], newLine: NewLineKind.CRLF }
    using api = openAPI(version)
    using program = api.createProgram(['src/Main.ts'], options)
    await using asyncApi = new AsyncAPI({ cwd: project, typescript: `typescript-${version}` })
    await using asyncProgram = await asyncApi.createProgram(['src/Main.ts'], options)
    expect(asyncProgram.getNewLine()).toBe(program.getNewLine())
    expect(asyncProgram.getCanonicalFileName('/A.ts')).toBe(program.getCanonicalFileName('/A.ts'))
    expect(asyncProgram.getProjectReferences()).toBe(program.getProjectReferences())
    expect(await asyncProgram.getBindDiagnostics()).toEqual(program.getBindDiagnostics())
    const sourceFile = await asyncProgram.getSourceFile('node_modules/typed/index.d.ts')
    expect(sourceFile && (await asyncProgram.isSourceFileFromExternalLibrary(sourceFile))).toBe(
      true,
    )
  })
})
