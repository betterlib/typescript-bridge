import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, parse } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { API, type CompilerOptions, type Diagnostic } from '../src/sync'

const project = mkdtempSync(join(tmpdir(), 'typescript-bridge-generated-'))
afterAll(() => rmSync(project, { recursive: true, force: true }))

const files = {
  'src/a.ts': "import { b } from './b'\nexport const a = b\n",
  'src/b.ts': 'export const b = 1\n',
  'src/tsconfig.json': '{ "compilerOptions": { "outDir": "out", "types": [] }, "files": ["a.ts"] }',
  'src/tsconfig.composite.json':
    '{ "compilerOptions": { "composite": true, "types": [] }, "files": ["a.ts"] }',
  'tsconfig.json': '{ "compilerOptions": { "outDir": "out", "types": [] }, "files": ["src/a.ts"] }',
  'package/node_modules/@types/installed/index.d.ts': 'declare const installed: number\n',
  'package/use.ts': 'export const used: number = installed\n',
  'package/tsconfig.json': '{ "compilerOptions": { "types": ["installed"] }, "files": ["use.ts"] }',
}
for (const [name, text] of Object.entries(files)) {
  mkdirSync(dirname(join(project, name)), { recursive: true })
  writeFileSync(join(project, name), text)
}

type Errors = { code: number; text: string; pos: number; messageChain: Errors; related: Errors }[]
const errorsOf = (diagnostics: readonly Diagnostic[] = []): Errors =>
  diagnostics
    .map(({ code, text, pos, messageChain, relatedInformation }) => ({
      code,
      text,
      pos,
      messageChain: errorsOf(messageChain),
      related: errorsOf(relatedInformation),
    }))
    .sort((a, b) => a.code - b.code || (a.text < b.text ? -1 : 1))

const reportedErrors = (
  version: '7.0' | '7.1',
  createOptions: (api: API) => { fileNames: readonly string[]; options: CompilerOptions },
) => {
  using api = new API({ cwd: project, typescript: `typescript-${version}` })
  const { fileNames, options } = createOptions(api)
  using program = api.createProgram(fileNames, options)
  return errorsOf([...program.getProgramDiagnostics(), ...program.getSemanticDiagnostics()])
}

// TypeScript 7.0 only builds programs from a tsconfig, so the bridge generates one.
describe('the tsconfig generated for TypeScript 7.0', () => {
  it.each<[CompilerOptions, number[]]>([
    [{ incremental: true }, [5074]],
    [{ incremental: true, outFile: 'out.js' }, [5074, 5102]],
    [{ incremental: true, tsBuildInfoFile: 'out.tsbuildinfo' }, []],
    [{ incremental: true, configFilePath: '' }, [5074]],
    [{ composite: true }, [6307]],
    [{ outDir: 'out' }, []],
    [{ declaration: true, declarationDir: 'types' }, []],
    [{ outDir: 'out', configFilePath: 'tsconfig.json' }, [5011]],
    [{ outDir: 'out', configFilePath: 'package/tsconfig.json' }, [5011, 6059, 6059]],
    [{ outDir: 'out', rootDir: 'src', configFilePath: 'package/tsconfig.json' }, []],
    [{ types: ['missing'] }, [2688]],
  ])('does not show in the errors for %j', (given, codes) => {
    const createOptions = () => ({ fileNames: ['src/a.ts'], options: { types: [], ...given } })
    const expected = reportedErrors('7.1', createOptions)
    expect(expected.map(({ code }) => code)).toEqual(codes)
    const withoutReasons = (errors: Errors) =>
      // 7.0 explains that the file is in the `files` list, 7.1 that it is a root file.
      errors.map((error) => (error.code === 6059 ? { ...error, messageChain: [] } : error))
    expect(withoutReasons(reportedErrors('7.0', createOptions))).toEqual(withoutReasons(expected))
  })

  it.each([
    ['tsconfig.json', [5011]],
    ['src/tsconfig.json', []],
    ['src/tsconfig.composite.json', [6307]],
  ])('does not show in the errors for the options of %s', (configFileName, codes) => {
    const createOptions = (api: API) => api.parseConfigFile(configFileName)
    const expected = reportedErrors('7.1', createOptions)
    expect(expected.map(({ code }) => code)).toEqual(codes)
    expect(reportedErrors('7.0', createOptions)).toEqual(expected)
  })
})

describe.each(['4.9', '5.9', '6.0', '7.0', '7.1'])('on TypeScript %s', (version) => {
  it('finds the @types next to the tsconfig that the options came from', () => {
    using api = new API({ cwd: project, typescript: `typescript-${version}` })
    const { fileNames, options } = api.parseConfigFile('package/tsconfig.json')
    using program = api.createProgram(fileNames, options)
    expect(program.getProgramDiagnostics()).toEqual([])
    expect(program.getSemanticDiagnostics()).toEqual([])
  })

  it('creates a program from the root of the file system', () => {
    using api = new API({ cwd: parse(project).root, typescript: `typescript-${version}` })
    using program = api.createProgram([join(project, 'src/b.ts')], { types: [] })
    expect(program.getSemanticDiagnostics()).toEqual([])
  })
})
