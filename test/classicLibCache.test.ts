import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isIdentifier, type Node } from '../src/ast'
import {
  API,
  type CompilerOptions,
  JsxEmit,
  ModuleDetectionKind,
  type Program,
  ScriptTarget,
} from '../src/sync'

const versions = ['4.9', '5.0', '5.9', '6.0'] as const
const require = createRequire(import.meta.url)

type ClassicTs = {
  sys: { readFile: (path: string, encoding?: string) => string | undefined }
}

const isInstalledLibEs5 = (filePath: string) => {
  const normalized = filePath.replaceAll('\\', '/')
  return normalized.includes('/node_modules/') && normalized.endsWith('/lib.es5.d.ts')
}

const countLibEs5Reads = (version: (typeof versions)[number], run: () => void) => {
  const ts = require(`typescript-${version}`) as ClassicTs
  const original = ts.sys.readFile.bind(ts.sys)
  let count = 0
  const spy = vi.spyOn(ts.sys, 'readFile').mockImplementation((filePath, encoding) => {
    if (isInstalledLibEs5(filePath)) count += 1
    return original(filePath, encoding)
  })
  try {
    run()
  } finally {
    spy.mockRestore()
  }
  return count
}

const snapshotProgram = (program: Program, fileName: string) => {
  const diagnostics = [
    ...program.getProgramDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...program.getSyntacticDiagnostics(fileName),
    ...program.getSemanticDiagnostics(fileName),
  ].map(({ code, fileName: file, startPosition, text }) => ({
    code,
    file: file?.slice(file.lastIndexOf('/') + 1),
    pos: startPosition,
    text,
  }))

  const sourceFile = program.getSourceFile(fileName)
  if (sourceFile === undefined) throw new Error(`${fileName} is not in the program.`)
  const { checker } = program.getProject()
  const answers: { text: string; type: string; symbol: string | undefined }[] = []
  const visit = (node: Node) => {
    if (isIdentifier(node)) {
      const type = checker.getTypeAtLocation(node)
      const symbol = checker.getSymbolAtLocation(node)
      answers.push({
        text: node.getText(sourceFile),
        type: checker.typeToString(type),
        symbol: symbol?.name,
      })
    }
    node.forEachChild(visit)
  }
  visit(sourceFile)
  return { diagnostics, answers }
}

let project: string
const write = (file: string, text: string) => writeFileSync(join(project, file), text)

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'typescript-bridge-lib-cache-'))
  write(
    'a.ts',
    [
      'export function greet(name: string | undefined) {',
      '  const len: number = name.length',
      '  return len',
      '}',
      'export const items = [1, 2, 3].map((x) => x.toString())',
      '',
    ].join('\n'),
  )
})

afterEach(() => rmSync(project, { recursive: true, force: true }))

describe.each(versions)('classic lib cache on TypeScript %s', (version) => {
  const openAPI = () => new API({ cwd: project, typescript: `typescript-${version}` })

  it('reuses default lib files across two live programs with identical options', () => {
    const options: CompilerOptions = {
      target: ScriptTarget.ES2020,
      strict: true,
      skipLibCheck: true,
    }
    const reads = countLibEs5Reads(version, () => {
      using api = openAPI()
      using first = api.createProgram(['a.ts'], options)
      using second = api.createProgram(['a.ts'], options)
      expect(snapshotProgram(second, 'a.ts')).toEqual(snapshotProgram(first, 'a.ts'))
    })
    expect(reads).toBe(1)
  })

  it('does not leak state across live programs with different options', () => {
    const optionPairs: [CompilerOptions, CompilerOptions][] = [
      [
        { target: ScriptTarget.ES2020, strict: false },
        { target: ScriptTarget.ES2020, strict: true },
      ],
      [
        { target: ScriptTarget.ES2015, strict: true },
        { target: ScriptTarget.ES2022, strict: true },
      ],
      [
        { target: ScriptTarget.ES2020, moduleDetection: ModuleDetectionKind.Legacy },
        { target: ScriptTarget.ES2020, moduleDetection: ModuleDetectionKind.Force },
      ],
      [
        { target: ScriptTarget.ES2020, jsx: JsxEmit.Preserve },
        { target: ScriptTarget.ES2020, jsx: JsxEmit.ReactJSX },
      ],
    ]

    for (const [pairA, pairB] of optionPairs) {
      const optsA = { ...pairA, skipLibCheck: true }
      const optsB = { ...pairB, skipLibCheck: true }
      using freshA = openAPI()
      using uncachedA = freshA.createProgram(['a.ts'], optsA)
      const expectedA = snapshotProgram(uncachedA, 'a.ts')

      using freshB = openAPI()
      using uncachedB = freshB.createProgram(['a.ts'], optsB)
      const expectedB = snapshotProgram(uncachedB, 'a.ts')

      using shared = openAPI()
      using progA = shared.createProgram(['a.ts'], optsA)
      using progB = shared.createProgram(['a.ts'], optsB)
      expect(snapshotProgram(progA, 'a.ts')).toEqual(expectedA)
      expect(snapshotProgram(progB, 'a.ts')).toEqual(expectedB)
    }
  })

  it('matches uncached output when used after another program sharing the cache is disposed', () => {
    const options: CompilerOptions = {
      target: ScriptTarget.ES2020,
      strict: true,
      skipLibCheck: true,
    }
    using fresh = openAPI()
    using uncached = fresh.createProgram(['a.ts'], options)
    const expected = snapshotProgram(uncached, 'a.ts')

    const reads = countLibEs5Reads(version, () => {
      using shared = openAPI()
      shared.createProgram(['a.ts'], options).dispose()
      using second = shared.createProgram(['a.ts'], options)
      expect(snapshotProgram(second, 'a.ts')).toEqual(expected)
    })
    expect(reads).toBe(1)
  })

  it('releases the cache on close() and does not share across API instances', () => {
    const options: CompilerOptions = {
      target: ScriptTarget.ES2020,
      strict: true,
      skipLibCheck: true,
    }
    const reads = countLibEs5Reads(version, () => {
      const api1 = openAPI()
      api1.createProgram(['a.ts'], options).dispose()
      api1.close()

      const api2 = openAPI()
      api2.createProgram(['a.ts'], options).dispose()
      api2.close()
    })
    expect(reads).toBe(2)
  })

  it('does not cache user .d.ts, node_modules types, or local lib.*.d.ts files', () => {
    const pkgDir = join(project, 'node_modules', '@types', 'sample')
    mkdirSync(pkgDir, { recursive: true })
    write('types.d.ts', 'declare const fromUser: number\n')
    write('lib.custom.d.ts', 'declare const fromLocalCustom: number\n')
    write('lib.es5.d.ts', 'declare const fromLocalEs5: number\n')
    writeFileSync(join(pkgDir, 'index.d.ts'), 'declare const fromPkg: number\n')
    write(
      'consumer.ts',
      [
        'export const u: string = fromUser',
        'export const c: string = fromLocalCustom',
        'export const e: string = fromLocalEs5',
        'export const p: string = fromPkg',
        '',
      ].join('\n'),
    )
    const options: CompilerOptions = {
      target: ScriptTarget.ES2020,
      skipLibCheck: true,
      types: ['sample'],
    }
    const roots = ['consumer.ts', 'types.d.ts', 'lib.custom.d.ts', 'lib.es5.d.ts']

    using api = openAPI()
    using before = api.createProgram(roots, options)
    expect(before.getSemanticDiagnostics().map(({ code }) => code)).toEqual([
      2322, 2322, 2322, 2322,
    ])

    write('types.d.ts', 'declare const fromUser: string\n')
    write('lib.custom.d.ts', 'declare const fromLocalCustom: string\n')
    write('lib.es5.d.ts', 'declare const fromLocalEs5: string\n')
    writeFileSync(join(pkgDir, 'index.d.ts'), 'declare const fromPkg: string\n')

    using after = api.createProgram(roots, options)
    expect(after.getSemanticDiagnostics().map(({ code }) => code)).toEqual([])
  })
})
