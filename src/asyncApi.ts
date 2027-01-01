import { type APIOptions, type Bridge, API as SyncAPI } from './api'
import type { Checker } from './checker'
import { checkerMethods } from './checkerMethodKinds'
import type { CompilerOptions } from './compilerOptions'
import type { FormatCodeSettings } from './formatCodeSettings'
import { lazy } from './lazy'
import type {
  DocumentIdentifier,
  JsonConfigFileLocation,
  ParsedCommandLine,
  Program,
  ReadConfigFileResponse,
} from './program'
import { type ProgramRequest, programRequests } from './programRequests'
import type { CreateSourceFileOptions, RetainedSourceFile } from './retainedSourceFile'
import type { CaseSensitivity } from './typescript71/enums/caseSensitivity.js'

// Node.js before 18.18 has no `Symbol.asyncDispose`; see disposeSymbol.ts.
const asyncDisposeSymbol: typeof Symbol.asyncDispose =
  Symbol.asyncDispose ?? (Symbol.for('Symbol.asyncDispose') as typeof Symbol.asyncDispose)

type Promised<F> = F extends (...args: infer A) => infer R ? (...args: A) => Promise<R> : never

type PromisedOverloads<F> = F extends {
  (...args: infer One): infer Result
  (...args: infer Many): infer Results
}
  ? { (...args: One): Promise<Result>; (...args: Many): Promise<Results> }
  : never

/** The methods that also take a list. */
type ListMethod = 'getSymbolAtPosition' | 'getSymbolOfSourceFile' | 'getTypeAtPosition'

/**
 * The checker of the asynchronous API: TypeScript 7.1's checker methods, each returning a
 * Promise. The symbols, types and signatures it resolves to are those of the synchronous
 * API, whose own methods answer synchronously.
 */
export type AsyncChecker = {
  [Method in Exclude<keyof Checker, ListMethod>]: Promised<Checker[Method]>
} & { [Method in ListMethod]: PromisedOverloads<Checker[Method]> }

export type AsyncProject = {
  readonly program: AsyncProgram
  readonly checker: AsyncChecker
  readonly configFileName: string | undefined
  readonly currentDirectory: string
}

type AsyncMethods<Keys extends keyof Program> = { [Key in Keys]: Promised<Program[Key]> }

/**
 * A compiled program, shaped like TypeScript 7.1's `Program` from `typescript/async`:
 * the methods that 7.1 answers without a round trip stay synchronous.
 */
export type AsyncProgram = Pick<
  Program,
  | 'getCurrentDirectory'
  | 'getCanonicalFileName'
  | 'getNewLine'
  | 'getCompilerOptions'
  | 'getRootFileNames'
  | 'getProjectReferences'
> &
  AsyncMethods<ProgramRequest | 'dispose'> & {
    getProject: () => AsyncProject
    [asyncDisposeSymbol]: () => Promise<void>
  }

// The work runs synchronously; an async function turns its result or throw into a Promise.
const promised =
  <A extends unknown[], R>(method: (...args: A) => R) =>
  async (...args: A) =>
    method(...args)

const promisedMethods = <T, Method extends keyof T & string>(
  target: T,
  methods: readonly Method[],
) =>
  Object.fromEntries(
    methods.map((method) => [method, promised(target[method] as (...args: unknown[]) => unknown)]),
  ) as { [Key in Method]: Promised<T[Key]> }

const toAsyncProgram = (program: Program): AsyncProgram => {
  const dispose = promised(program.dispose)
  const project = lazy((): AsyncProject => {
    const { checker, configFileName, currentDirectory } = program.getProject()
    return {
      program: asyncProgram,
      checker: promisedMethods(checker, checkerMethods) as AsyncChecker,
      configFileName,
      currentDirectory,
    }
  })
  const asyncProgram: AsyncProgram = {
    ...promisedMethods(program, programRequests),
    getCurrentDirectory: program.getCurrentDirectory,
    getCanonicalFileName: program.getCanonicalFileName,
    getNewLine: program.getNewLine,
    getCompilerOptions: program.getCompilerOptions,
    getRootFileNames: program.getRootFileNames,
    getProjectReferences: program.getProjectReferences,
    getProject: () => {
      // Keep the synchronous program's disposal guard active even after caching the wrapper.
      program.getProject()
      return project()
    },
    dispose,
    [asyncDisposeSymbol]: dispose,
  }
  return asyncProgram
}

/** A source file that belongs to no program; see the synchronous `RetainedSourceFile`. */
export type AsyncRetainedSourceFile = Pick<RetainedSourceFile, 'sourceFile'> & {
  dispose: () => Promise<void>
  [asyncDisposeSymbol]: () => Promise<void>
}

const toAsyncRetained = (retained: RetainedSourceFile): AsyncRetainedSourceFile => {
  const dispose = async () => retained.dispose()
  return { sourceFile: retained.sourceFile, dispose, [asyncDisposeSymbol]: dispose }
}

/**
 * Entry point of the asynchronous API, shaped like TypeScript 7.1's `API` from
 * `typescript/async`, and running on whichever TypeScript between 4.9 and 7.x is installed.
 *
 * It runs the synchronous API and hands back its results as Promises, so each call still
 * blocks the thread while TypeScript works. It exists so that code written against 7.1's
 * asynchronous API runs on older versions too.
 *
 * @example
 * await using api = new API({ cwd: projectDir })
 * const config = await api.parseConfigFile('tsconfig.json')
 * await using program = await api.createProgram(config.fileNames, config.options)
 * for (const diagnostic of await program.getSemanticDiagnostics()) console.log(diagnostic.text)
 *
 * @throws {UnsupportedTypeScriptError} When the installed TypeScript is outside `>=4.9 <8`.
 */
export class API {
  readonly bridge: AsyncBridge
  private readonly api: SyncAPI
  private readonly programs = new WeakMap<AsyncProgram, Program>()

  constructor(options: APIOptions = {}) {
    this.api = new SyncAPI(options)
    const { backend, capability, approximationsOf, findConfigFile, parseConfigFileWithReferences } =
      this.api.bridge
    this.bridge = {
      backend,
      capability,
      approximationsOf: (program) => {
        const syncProgram = this.programs.get(program)
        return syncProgram === undefined ? [] : approximationsOf(syncProgram)
      },
      findConfigFile: async (path, configName) => findConfigFile(path, configName),
      parseConfigFileWithReferences: async (file) => parseConfigFileWithReferences(file),
    }
  }

  getCurrentDirectory() {
    return this.api.getCurrentDirectory()
  }

  getNewLine() {
    return this.api.getNewLine()
  }

  getCanonicalFileName(fileName: string): string {
    return this.api.getCanonicalFileName(fileName)
  }

  getCaseSensitivity(): CaseSensitivity {
    return this.api.getCaseSensitivity()
  }

  async getEffectiveTypeRoots(compilerOptions: CompilerOptions): Promise<readonly string[]> {
    return this.api.getEffectiveTypeRoots(compilerOptions)
  }

  async getTsBuildInfoEmitOutputFilePath(
    compilerOptions: CompilerOptions,
  ): Promise<string | undefined> {
    return this.api.getTsBuildInfoEmitOutputFilePath(compilerOptions)
  }

  async getDefaultFormatCodeSettings(): Promise<FormatCodeSettings> {
    return this.api.getDefaultFormatCodeSettings()
  }

  /** Creates a program as the synchronous `API.createProgram` does. */
  async createProgram(
    rootFiles: readonly DocumentIdentifier[],
    compilerOptions: CompilerOptions,
  ): Promise<AsyncProgram> {
    const program = this.api.createProgram(rootFiles, compilerOptions)
    const asyncProgram = toAsyncProgram(program)
    this.programs.set(asyncProgram, program)
    return asyncProgram
  }

  /** Parses text into a syntax tree as the synchronous `API.createSourceFile` does. */
  async createSourceFile(
    fileName: string,
    sourceText: string,
    options?: CreateSourceFileOptions,
  ): Promise<AsyncRetainedSourceFile> {
    return toAsyncRetained(this.api.createSourceFile(fileName, sourceText, options))
  }

  async createSourceFileFromFile(
    file: DocumentIdentifier,
    options?: CreateSourceFileOptions,
  ): Promise<AsyncRetainedSourceFile> {
    return toAsyncRetained(this.api.createSourceFileFromFile(file, options))
  }

  async parseConfigFile(file: DocumentIdentifier): Promise<ParsedCommandLine> {
    return this.api.parseConfigFile(file)
  }

  async readConfigFile(file: DocumentIdentifier): Promise<ReadConfigFileResponse> {
    return this.api.readConfigFile(file)
  }

  async parseConfigFileTextToJson(
    fileName: string,
    jsonText: string,
  ): Promise<ReadConfigFileResponse> {
    return this.api.parseConfigFileTextToJson(fileName, jsonText)
  }

  async parseJsonConfigFileContent(
    json: unknown,
    options: JsonConfigFileLocation,
  ): Promise<ParsedCommandLine> {
    return this.api.parseJsonConfigFileContent(json, options)
  }

  /** @throws {UnavailableError} On TypeScript 7.0, whose API has no counterpart. */
  async parseCommandLine(commandLine: readonly string[]): Promise<ParsedCommandLine> {
    return this.api.parseCommandLine(commandLine)
  }

  async close() {
    this.api.close()
  }

  async [asyncDisposeSymbol]() {
    this.api.close()
  }
}

/** What typescript-bridge adds next to the TypeScript 7.1 API surface, for the asynchronous API. */
export type AsyncBridge = Pick<Bridge, 'backend' | 'capability'> & {
  approximationsOf: (program: AsyncProgram) => ReturnType<Bridge['approximationsOf']>
  /** Finds the nearest tsconfig for a file or directory, as the synchronous method does. */
  findConfigFile: (
    ...args: Parameters<Bridge['findConfigFile']>
  ) => Promise<ReturnType<Bridge['findConfigFile']>>
  /** Parses a tsconfig and the projects it references, as the synchronous method does. */
  parseConfigFileWithReferences: (
    ...args: Parameters<Bridge['parseConfigFileWithReferences']>
  ) => Promise<ReturnType<Bridge['parseConfigFileWithReferences']>>
}
