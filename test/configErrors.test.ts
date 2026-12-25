import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { API } from '../src/sync'

const versions = ['4.9', '5.0', '5.9', '6.0', '7.0', '7.1'] as const
type Version = (typeof versions)[number]

const project = mkdtempSync(join(tmpdir(), 'typescript-bridge-config-'))
const write = (file: string, text: string) => {
  mkdirSync(dirname(join(project, file)), { recursive: true })
  writeFileSync(join(project, file), text)
}
afterAll(() => rmSync(project, { recursive: true, force: true }))

write('a.ts', 'export const a = 1\n')
const configs = {
  'malformed.json': '{ "compilerOptions": { "strict": true, "files": ["a.ts"] }',
  'missing-extends.json': '{ "extends": "./nope.json", "files": ["a.ts"] }',
  'unknown-option.json': '{ "compilerOptions": { "bogus": true }, "files": ["a.ts"] }',
  'wrong-type.json': '{ "compilerOptions": { "strict": "yes" }, "files": ["a.ts"] }',
  'invalid-enum.json': '{ "compilerOptions": { "module": "commonjs2" }, "files": ["a.ts"] }',
  // A spelling that TypeScript 5.0 added; 4.9 only knows `node`.
  'newer-enum.json':
    '{ "compilerOptions": { "module": "commonjs", "moduleResolution": "node10" }, "files": ["a.ts"] }',
}
for (const [name, text] of Object.entries(configs)) write(name, text)

write('sub/lib/value.ts', 'export const value = 1\n')
write('sub/main.ts', "import { value } from '@lib/value'\nexport const text: string = value\n")
write(
  'sub/tsconfig.json',
  '{ "compilerOptions": { "strict": true, "skipLibCheck": true, "paths": { "@lib/*": ["./lib/*"] } }, "files": ["main.ts"] }',
)

write(
  'lib/main.ts',
  'export const root: HTMLElement | null = document.body\nexport const text: string = [1].at(0)\n',
)
write(
  'lib/tsconfig.json',
  '{ "compilerOptions": { "strict": true, "skipLibCheck": true, "lib": ["ES2022", "dom"], "types": [] }, "files": ["main.ts"] }',
)

write('base-url/src/value.ts', 'export const value = 1\n')
write(
  'base-url/src/main.ts',
  "import { value } from '@/value'\nexport const text: string = value\n",
)
// TypeScript 6.0 reports `baseUrl` as deprecated unless told otherwise, which older versions reject.
for (const [name, extra] of [
  ['tsconfig.json', ''],
  ['tsconfig.6.0.json', '"ignoreDeprecations": "6.0", '],
])
  write(
    `base-url/${name}`,
    `{ "compilerOptions": { ${extra}"strict": true, "skipLibCheck": true, "module": "esnext", "moduleResolution": "node", "baseUrl": "./src", "paths": { "@/*": ["*"] }, "types": [] }, "files": ["src/main.ts"] }`,
  )

const invalidPaths = [
  { paths: { a: 'b' }, expected: { a: [] }, codes: [] },
  { paths: ['x'], expected: undefined, codes: [5024] },
  { paths: { a: [1] }, expected: { a: [] }, codes: [] },
  {
    paths: { a: ['one', null, 'two'], b: null },
    expected: { a: ['one', 'two'], b: [] },
    codes: [],
  },
].map(({ paths, expected, codes }, index) => {
  const config = { compilerOptions: { paths }, files: ['a.ts'] }
  const file = `paths-${index}.json`
  write(file, JSON.stringify(config))
  return { file, config, expected, codes }
})

const tscErrorCodes = (version: Version, args: readonly string[]) => {
  const tsc = fileURLToPath(
    new URL(`../node_modules/typescript-${version}/bin/tsc`, import.meta.url),
  )
  const output = (() => {
    try {
      return execFileSync(process.execPath, [tsc, ...args, '--pretty', 'false'], {
        cwd: project,
        encoding: 'utf8',
      })
    } catch (error) {
      return (error as { stdout: string }).stdout
    }
  })()
  return [...output.matchAll(/error TS(\d+):/g)].map(([, code]) => Number(code)).sort()
}

// `tsc --showConfig` reports a tsconfig's errors without building the program. 7.0's prints
// none, and its config parsing is 7.1's, so 7.1 is the oracle there.
const configErrorCodes = (version: Version, config: string) =>
  tscErrorCodes(version === '7.0' ? '7.1' : version, ['-p', config, '--showConfig'])

describe.each(versions)('TypeScript %s', (version) => {
  const openAPI = () => new API({ cwd: project, typescript: `typescript-${version}` })

  it.each(Object.keys(configs))('returns the errors tsc --showConfig reports for %s', (config) => {
    using api = openAPI()
    const { errors } = api.parseConfigFile(config)
    expect(errors.map(({ code }) => code).sort()).toEqual(configErrorCodes(version, config))
  })

  it('throws for a config file that does not exist, like TypeScript 7.1', () => {
    using api = openAPI()
    expect(() => api.parseConfigFile('missing.json')).toThrow(/could not read file/)
  })

  it.each(invalidPaths)(
    'parses malformed mappings in $file',
    ({ file, config, expected, codes }) => {
      using api = openAPI()
      for (const parsed of [
        api.parseJsonConfigFileContent(config, { configDirectory: '.' }),
        api.parseConfigFile(file),
      ]) {
        expect(parsed.options.paths).toEqual(expected)
        expect(parsed.errors.map(({ code }) => code)).toEqual(codes)
      }
    },
  )

  it('reports a non-array paths target as a program diagnostic', () => {
    using api = openAPI()
    // @ts-expect-error An untyped caller can supply a string instead of an array.
    using program = api.createProgram(['a.ts'], { paths: { a: 'b' } })
    expect(program.getProgramDiagnostics().map(({ code }) => code)).toEqual([5063])
  })

  it('resolves paths from a tsconfig in a subdirectory against that directory', () => {
    using api = openAPI()
    const { fileNames, options } = api.parseConfigFile('sub/tsconfig.json')
    using program = api.createProgram(fileNames, options)
    const codes = program.getSemanticDiagnostics().map(({ code }) => code)
    // 2322: the import resolved and its type reached `text`; 2307 would mean it did not.
    expect(codes).toEqual([2322])
    expect(codes).toEqual(tscErrorCodes(version, ['-p', 'sub/tsconfig.json', '--noEmit']))
  })
  it('takes lib from a tsconfig', () => {
    using api = openAPI()
    const { fileNames, options } = api.parseConfigFile('lib/tsconfig.json')
    using program = api.createProgram(fileNames, options)
    const codes = [...program.getProgramDiagnostics(), ...program.getSemanticDiagnostics()].map(
      ({ code }) => code,
    )
    // 2322 alone: both `document` and `Array.prototype.at` are known.
    expect(codes).toEqual([2322])
    expect(codes).toEqual(tscErrorCodes(version, ['-p', 'lib/tsconfig.json', '--noEmit']))
    expect(api.bridge.approximationsOf(program)).toEqual([])
  })

  it('takes lib as the file names parseConfigFile returns', () => {
    using api = openAPI()
    using program = api.createProgram(['lib/main.ts'], { lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'] })
    expect(program.getProgramDiagnostics()).toEqual([])
    expect(program.getSemanticDiagnostics().map(({ code }) => code)).toEqual([2322])
  })
})

// TypeScript 7 removed `baseUrl`.
describe.each(['4.9', '5.0', '5.9', '6.0'] as const)('baseUrl on TypeScript %s', (version) => {
  it('resolves relative paths against it, not against the directory of the tsconfig', () => {
    using api = new API({ cwd: project, typescript: `typescript-${version}` })
    const config = version === '6.0' ? 'base-url/tsconfig.6.0.json' : 'base-url/tsconfig.json'
    const { fileNames, options } = api.parseConfigFile(config)
    using program = api.createProgram(fileNames, options)
    const codes = program.getSemanticDiagnostics().map(({ code }) => code)
    expect(codes).toEqual([2322])
    expect(codes).toEqual(tscErrorCodes(version, ['-p', config, '--noEmit']))
  })
})
