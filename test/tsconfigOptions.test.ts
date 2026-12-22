import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type * as Classic from 'typescript'
import { afterAll, describe, expect, it } from 'vitest'
import { API, type CompilerOptions } from '../src/sync'

const project = mkdtempSync(join(tmpdir(), 'typescript-bridge-options-')).split('\\').join('/')
const write = (file: string, text: string) => {
  mkdirSync(dirname(join(project, file)), { recursive: true })
  writeFileSync(join(project, file), text)
}
afterAll(() => rmSync(project, { recursive: true, force: true }))

// A stand-in for the default library, which would take most of the time.
write(
  'globals.d.ts',
  `interface Array<T> { length: number; [index: number]: T }
interface Boolean {} interface Number {} interface String {} interface Symbol {} interface RegExp {}
interface Object {} interface Function {} interface CallableFunction {} interface NewableFunction {}
interface IArguments {} interface Promise<T> {} interface PromiseLike<T> {} interface ImportMeta {}
declare namespace JSX { interface Element {} interface IntrinsicElements { [name: string]: unknown } }
`,
)
write('types/ambient/index.d.ts', 'declare const ambient: number\n')
write('src/dep.ts', 'export const dep = 1\n')
write('src/dep.ios.ts', "export const dep = 'ios'\n")
write('src/data.json', '{ "value": 1 }\n')
write('script.js', "/** @type {number} */\nexport const wrong = 'text'\n")
write(
  'node_modules/pkg/package.json',
  '{ "name": "pkg", "types": "main.d.ts", "exports": { "custom": { "types": "./custom.d.ts" }, "default": { "types": "./default.d.ts" } } }',
)
write('node_modules/pkg/main.d.ts', 'export const value: boolean\n')
write('node_modules/pkg/custom.d.ts', 'export const value: number\n')
write('node_modules/pkg/default.d.ts', 'export const value: string\n')
// Every statement is an error, or stops being one, with some option.
write(
  'main.tsx',
  `import { value } from 'pkg'
import { dep } from './src/dep'
import { dep as mapped } from '@/dep'
import data from './src/data.json'
import './missing'
export const fromPackage: { never: 1 } = value
export const fromFile: { never: 1 } = dep
export const fromTypes: { never: 1 } = ambient
export const element = <div />
export function implicit(parameter, flag?: number) { if (flag) return 1 }
export class Base { field: number; method() { return 1 } }
export class Derived extends Base { method() { return 2 } }
export const exact: { optional?: number } = { optional: undefined }
export const nullish: string = null
export const indexed = (record: { [key: string]: number }) => {
  const result: { never: 1 } = record.name
  return result
}
switch (1 as number) { case 1: implicit(1); case 2: break }
label: for (;;) {}
`,
)

type Sample = { value: unknown; with?: Record<string, unknown> }
const on: Sample = { value: true }
const off: Sample = { value: false }

// One value per option, chosen to differ from the default. The type makes a new option fail
// the type check until it has a sample here.
const samples: Record<Exclude<keyof CompilerOptions, 'configFilePath'>, Sample> = {
  allowJs: on,
  allowArbitraryExtensions: on,
  allowImportingTsExtensions: on,
  allowNonTsExtensions: on,
  allowUmdGlobalAccess: on,
  allowUnreachableCode: off,
  allowUnusedLabels: off,
  assumeChangesOnlyAffectDirectDependencies: on,
  checkJs: { value: true, with: { allowJs: true } },
  customConditions: { value: ['custom'], with: { module: 'esnext', moduleResolution: 'bundler' } },
  composite: on,
  emitDeclarationOnly: { value: true, with: { declaration: true } },
  emitBOM: on,
  emitDecoratorMetadata: on,
  declaration: on,
  declarationDir: { value: './declarations', with: { declaration: true } },
  declarationMap: { value: true, with: { declaration: true } },
  deduplicatePackages: off,
  disableSizeLimit: on,
  disableSourceOfProjectReferenceRedirect: on,
  disableSolutionSearching: on,
  disableReferencedProjectLoad: on,
  erasableSyntaxOnly: on,
  exactOptionalPropertyTypes: on,
  experimentalDecorators: on,
  forceConsistentCasingInFileNames: off,
  isolatedModules: on,
  isolatedDeclarations: { value: false, with: { declaration: true } },
  ignoreConfig: on,
  ignoreDeprecations: { value: '5.0' },
  importHelpers: on,
  inlineSourceMap: on,
  inlineSources: { value: true, with: { sourceMap: true } },
  init: on,
  incremental: on,
  jsx: { value: 'react' },
  jsxFactory: { value: 'h', with: { jsx: 'react' } },
  jsxFragmentFactory: { value: 'Fragment', with: { jsx: 'react', jsxFactory: 'h' } },
  jsxImportSource: { value: 'pkg', with: { jsx: 'react-jsx' } },
  lib: { value: ['es2020', 'dom'], with: { noLib: undefined } },
  libReplacement: off,
  locale: { value: 'ja' },
  mapRoot: { value: './maps', with: { sourceMap: true } },
  module: { value: 'nodenext' },
  moduleResolution: { value: 'nodenext', with: { module: 'nodenext' } },
  moduleSuffixes: { value: ['.ios', ''] },
  moduleDetection: { value: 'force' },
  newLine: { value: 'crlf' },
  noEmit: on,
  noCheck: on,
  noErrorTruncation: on,
  noFallthroughCasesInSwitch: on,
  noImplicitAny: off,
  noImplicitThis: off,
  noImplicitReturns: on,
  noEmitHelpers: on,
  noLib: on,
  noPropertyAccessFromIndexSignature: on,
  noUncheckedIndexedAccess: on,
  noEmitOnError: on,
  noUnusedLocals: on,
  noUnusedParameters: on,
  noResolve: on,
  noImplicitOverride: on,
  noUncheckedSideEffectImports: on,
  outDir: { value: './out' },
  paths: { value: { '@/*': ['./src/*'] } },
  plugins: { value: [{ name: 'plugin', setting: 1 }] },
  preserveConstEnums: on,
  preserveSymlinks: on,
  project: { value: './other.json' },
  resolveJsonModule: on,
  resolvePackageJsonExports: {
    value: false,
    with: { module: 'esnext', moduleResolution: 'bundler' },
  },
  resolvePackageJsonImports: {
    value: false,
    with: { module: 'esnext', moduleResolution: 'bundler' },
  },
  removeComments: on,
  disableDynamicImportExtensionRewriting: on,
  rewriteRelativeImportExtensions: on,
  reactNamespace: { value: 'Preact', with: { jsx: 'react' } },
  rootDir: { value: './src' },
  rootDirs: { value: ['./src', './types'] },
  skipLibCheck: on,
  stableTypeOrdering: on,
  strict: off,
  strictBindCallApply: off,
  strictBuiltinIteratorReturn: off,
  strictFunctionTypes: off,
  strictNullChecks: off,
  strictPropertyInitialization: off,
  stripInternal: on,
  skipDefaultLibCheck: on,
  sourceMap: on,
  sourceRoot: { value: './sources', with: { sourceMap: true } },
  suppressOutputPathCheck: on,
  target: { value: 'es2020' },
  // It prints to the console instead of changing a result.
  traceResolution: off,
  tsBuildInfoFile: { value: './info.tsbuildinfo', with: { incremental: true } },
  typeRoots: { value: ['./types'], with: { types: undefined } },
  types: { value: ['ambient'], with: { typeRoots: ['./types'] } },
  useDefineForClassFields: off,
  useUnknownInCatchVariables: off,
  verbatimModuleSyntax: on,
  maxNodeModuleJsDepth: { value: 2 },
  allowSyntheticDefaultImports: on,
  alwaysStrict: off,
  baseUrl: { value: './src', with: { paths: { '@/*': ['*'] } } },
  downlevelIteration: on,
  esModuleInterop: on,
  outFile: { value: './out.js', with: { module: 'system' } },
}

const configs: Record<string, Record<string, unknown>> = {
  ...Object.fromEntries(
    Object.entries(samples).map(([option, { value, with: others }]) => [
      option,
      { ...others, [option]: value },
    ]),
  ),
  // TypeScript rejects a target that does not start with `./` unless `baseUrl` is set.
  'paths-not-relative': { paths: { '@/*': ['src/*'] } },
  'jsx-react-native': { jsx: 'react-native' },
}
const options = Object.keys(configs)

for (const [option, tested] of Object.entries(configs)) {
  const compilerOptions = { strict: true, noLib: true, types: [], ...tested }
  const files = [
    ...(option === 'lib' ? [] : ['globals.d.ts']),
    'main.tsx',
    ...(option === 'checkJs' ? ['script.js'] : []),
  ]
  write(`${option}.json`, JSON.stringify({ compilerOptions, files }))
}

const codesOf = (diagnostics: readonly { code: number }[]) =>
  diagnostics.map(({ code }) => code).sort((a, b) => a - b)

// parseConfigFile marks its options with a symbol, and 7.x adds the base of `paths`. Not every
// program reports them back.
const withoutMarkers = (parsed: CompilerOptions & { pathsBasePath?: unknown }) => {
  const { pathsBasePath: _, ...reported } = parsed
  return Object.fromEntries(Object.entries(reported))
}

const requireFromHere = createRequire(import.meta.url)

describe.each(['4.9', '5.0', '5.9', '6.0'] as const)('TypeScript %s', (version) => {
  const ts = requireFromHere(`typescript-${version}`) as typeof Classic

  // The same TypeScript without the bridge.
  let oldProgram: Classic.Program | undefined
  const codesWithoutBridge = (config: string) => {
    const parsed = ts.getParsedCommandLineOfConfigFile(config, undefined, {
      ...ts.sys,
      getCurrentDirectory: () => project,
      onUnRecoverableConfigFileDiagnostic: () => {},
    })
    if (parsed === undefined) throw new Error(`could not read ${config}`)
    const host = ts.createCompilerHost(parsed.options)
    host.getCurrentDirectory = () => project
    const program = ts.createProgram({
      rootNames: parsed.fileNames,
      options: parsed.options,
      host,
      oldProgram,
    })
    oldProgram = program
    return codesOf([
      ...parsed.errors,
      ...program.getOptionsDiagnostics(),
      ...program.getSyntacticDiagnostics(),
      ...program.getSemanticDiagnostics(),
    ])
  }

  it('compiles every tsconfig option as it does without the bridge', () => {
    using api = new API({ cwd: project, typescript: `typescript-${version}` })
    for (const option of options) {
      const { fileNames, options: parsed, errors } = api.parseConfigFile(`${option}.json`)
      using program = api.createProgram(fileNames, parsed)
      const codes = codesOf([
        ...errors,
        ...program.getProgramDiagnostics(),
        ...program.getSyntacticDiagnostics(),
        ...program.getSemanticDiagnostics(),
      ])
      expect(codes, option).toEqual(codesWithoutBridge(`${project}/${option}.json`))
      expect(program.getCompilerOptions(), option).toEqual(withoutMarkers(parsed))
    }
  }, 60_000)
})

describe.each(['7.0', '7.1'] as const)('TypeScript %s', (version) => {
  const tsc = fileURLToPath(
    new URL(`../node_modules/typescript-${version}/bin/tsc`, import.meta.url),
  )
  const tscCodes = (option: string) =>
    new Promise<number[]>((resolve) => {
      const args = [tsc, '-p', `${option}.json`, '--noEmit', '--pretty', 'false']
      execFile(process.execPath, args, { cwd: project }, (_, stdout) =>
        resolve(
          [...stdout.matchAll(/error TS(\d+):/g)]
            .map(([, code]) => Number(code))
            .sort((a, b) => a - b),
        ),
      )
    })

  it('compiles every tsconfig option as its own tsc does', async () => {
    using api = new API({ cwd: project, typescript: `typescript-${version}` })
    const pending = [...options]
    const compareNext = async (): Promise<void> => {
      const option = pending.shift()
      if (option === undefined) return
      const expected = await tscCodes(option)
      const { fileNames, options: parsed, errors } = api.parseConfigFile(`${option}.json`)
      using program = api.createProgram(fileNames, { ...parsed, noEmit: true })
      const early = codesOf([
        ...errors,
        ...program.getProgramDiagnostics(),
        ...program.getSyntacticDiagnostics(),
      ])
      const all = codesOf([
        ...errors,
        ...program.getProgramDiagnostics(),
        ...program.getSyntacticDiagnostics(),
        ...program.getSemanticDiagnostics(),
      ])
      // tsc stops before type checking when the options or the syntax have errors.
      expect([early, all], option).toContainEqual(expected)
      if (early.length === 0) expect(all, option).toEqual(expected)
      await compareNext()
    }
    await Promise.all(Array.from({ length: 4 }, compareNext))
  }, 60_000)

  it('reports every tsconfig option as TypeScript 7.1 parses it', () => {
    using api = new API({ cwd: project, typescript: `typescript-${version}` })
    using reference = new API({ cwd: project, typescript: 'typescript-7.1' })
    for (const option of options) {
      const { fileNames, options: parsed, errors } = api.parseConfigFile(`${option}.json`)
      const { options: expected } = reference.parseConfigFile(`${option}.json`)
      // 7.0 leaves `plugins` out of what it parses, and does not act on it either.
      const { plugins, ...comparable } = withoutMarkers(expected)
      // An option with an error is one that 7.1 added.
      if (errors.length === 0) {
        expect(withoutMarkers(parsed), option).toEqual(
          version === '7.0' || plugins === undefined ? comparable : { ...comparable, plugins },
        )
      }
      using program = api.createProgram(fileNames, parsed)
      const { paths, ...reported } = withoutMarkers(program.getCompilerOptions())
      const { paths: relativePaths, ...others } = withoutMarkers(parsed)
      expect(reported, option).toEqual(others)
      // The unstable backend makes `paths` absolute; tsc agrees with where they lead.
      expect(Object.keys(paths ?? {}), option).toEqual(Object.keys(relativePaths ?? {}))
    }
  }, 60_000)
})
