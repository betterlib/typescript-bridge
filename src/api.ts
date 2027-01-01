import { type Approximation, ApproximationError } from './approximation'
import { type BackendInfo, loadBackend } from './backend/loadBackend'
import {
  type Capability,
  capabilityOf,
  checkerMethodOf,
  type Feature,
  isFeature,
} from './capability'
import type { CompilerOptions } from './compilerOptions'
import { createDisposeGuard } from './disposeGuard'
import { disposeSymbol } from './disposeSymbol'
import { findConfigFile } from './findConfigFile'
import type { FormatCodeSettings } from './formatCodeSettings'
import { parseConfigWithReferences } from './parseConfigWithReferences'
import type { DefaultsMode } from './prepareConfigJson'
import type {
  ConfiguredProject,
  DocumentIdentifier,
  JsonConfigFileLocation,
  ParsedCommandLine,
  Program,
  ReadConfigFileResponse,
} from './program'
import { readSourceText } from './readSourceText'
import type { CreateSourceFileOptions, RetainedSourceFile } from './retainedSourceFile'
import { toFileName } from './toFileName'
import type { CaseSensitivity } from './typescript71/enums/caseSensitivity.js'
import { ScriptKind } from './typescript71/enums/scriptKind.js'

export type APIOptions = {
  /** Directory that relative file names resolve against. Defaults to `process.cwd()`. */
  cwd?: string | undefined
  /**
   * Module specifier of the TypeScript to drive, resolved from where typescript-bridge
   * is installed. Defaults to `typescript`; use an alias such as
   * `@typescript/typescript6` to pick one of several installs.
   */
  typescript?: string | undefined
  /**
   * Overrides which defaults fill unset compiler options. By default, options from
   * `parseConfigFile` keep the installed TypeScript's defaults and all other options
   * get TypeScript 7.1's.
   */
  defaults?: DefaultsMode | undefined
  /**
   * `error` makes `createProgram` throw an `ApproximationError` when an option the
   * caller set cannot be honored by the installed TypeScript. Defaults to `allow`,
   * which builds the program and records the approximation.
   */
  approximation?: 'allow' | 'error' | undefined
}

/** What typescript-bridge adds next to the TypeScript 7.1 API surface. */
export type Bridge = {
  readonly backend: BackendInfo
  capability: (feature: Feature) => Capability
  /** The options the backend could not take as given when `program` was created. */
  approximationsOf: (program: Program) => readonly Approximation[]
  /**
   * Finds the nearest tsconfig for a file or directory, in its directory or one above it.
   * Another `configName` such as `jsconfig.json` can be looked for instead.
   */
  findConfigFile: (path: DocumentIdentifier, configName?: string) => string | undefined
  /**
   * Parses a tsconfig and every project it references, directly or not. Each project comes after
   * the ones it references, as `tsc --build` orders them, so the given one is last.
   *
   * A reference to a missing file, and a circular one without `circular: true`, is an error of
   * the project that has it.
   *
   * @example
   * for (const { fileNames, options } of api.bridge.parseConfigFileWithReferences('tsconfig.json')) {
   *   using program = api.createProgram(fileNames, options)
   * }
   */
  parseConfigFileWithReferences: (file: DocumentIdentifier) => readonly ConfiguredProject[]
}

/**
 * Entry point of the synchronous API, shaped like TypeScript 7.1's `API` from
 * `typescript/sync`, and running on whichever TypeScript between 4.9 and 7.x is installed.
 *
 * @example
 * using api = new API({ cwd: projectDir })
 * const config = api.parseConfigFile('tsconfig.json')
 * using program = api.createProgram(config.fileNames, config.options)
 * for (const diagnostic of program.getSemanticDiagnostics()) console.log(diagnostic.text)
 *
 * @throws {UnsupportedTypeScriptError} When the installed TypeScript is outside `>=4.9 <8`.
 */
export class API {
  readonly bridge: Bridge
  private readonly backend: ReturnType<typeof loadBackend>
  private readonly currentDirectory: string
  private readonly options: APIOptions
  private readonly guard = createDisposeGuard('API')
  private readonly approximations = new WeakMap<Program, readonly Approximation[]>()

  constructor(options: APIOptions = {}) {
    this.options = options
    this.currentDirectory = toFileName('.', options.cwd ?? process.cwd())
    this.backend = loadBackend(options.typescript ?? 'typescript', this.currentDirectory)
    const backend = this.backend.info
    this.bridge = {
      backend,
      capability: (feature) => {
        if (!isFeature(feature)) {
          throw new TypeError(`Unknown feature: ${String(feature)}`)
        }
        const method = checkerMethodOf(feature)
        return method === undefined
          ? capabilityOf(backend.kind, feature as Exclude<Feature, `checker.${string}`>)
          : this.backend.checkerCapability(method)
      },
      approximationsOf: (program) => this.approximations.get(program) ?? [],
      findConfigFile: (path, configName = 'tsconfig.json') =>
        findConfigFile(toFileName(path, this.currentDirectory), configName),
      parseConfigFileWithReferences: (file) => {
        this.guard.ensureAlive()
        return parseConfigWithReferences(
          toFileName(file, this.currentDirectory),
          this.backend.parseConfigFile,
          this.backend.getCanonicalFileName,
        )
      },
    }
  }

  getCurrentDirectory() {
    return this.currentDirectory
  }

  /** The line break TypeScript 7.1 writes, which is `\n` on every platform. */
  getNewLine() {
    return '\n'
  }

  /**
   * The form in which TypeScript compares file names: in lower case on a case-insensitive file
   * system, unchanged otherwise.
   */
  getCanonicalFileName(fileName: string): string {
    this.guard.ensureAlive()
    return this.backend.getCanonicalFileName(fileName)
  }

  /** Whether file names compare case-sensitively on the current file system. */
  getCaseSensitivity(): CaseSensitivity {
    this.guard.ensureAlive()
    return this.backend.getCaseSensitivity()
  }

  /**
   * The `typeRoots` of the options, or else every `node_modules/@types` from the tsconfig, or the
   * current directory, up to the root. The directories need not exist.
   */
  getEffectiveTypeRoots(compilerOptions: CompilerOptions): readonly string[] {
    this.guard.ensureAlive()
    return this.backend.getEffectiveTypeRoots(compilerOptions)
  }

  /** Where the `.tsbuildinfo` belongs, or `undefined` if the options do not produce one. */
  getTsBuildInfoEmitOutputFilePath(compilerOptions: CompilerOptions): string | undefined {
    this.guard.ensureAlive()
    return this.backend.getTsBuildInfoEmitOutputFilePath(compilerOptions)
  }

  /** The formatting settings TypeScript 7.1 uses by default. */
  getDefaultFormatCodeSettings(): FormatCodeSettings {
    this.guard.ensureAlive()
    return this.backend.getDefaultFormatCodeSettings()
  }

  /**
   * Creates a program from root files and compiler options.
   *
   * Unset options get TypeScript 7.1's defaults unless the options came from
   * `parseConfigFile`. Options the installed TypeScript cannot express are dropped or
   * replaced by the closest value and listed by `api.bridge.approximationsOf(program)`.
   *
   * @throws {ApproximationError} With `approximation: 'error'`, when an explicitly set option cannot be honored.
   * @throws {TypeError} When the value of an option has the wrong type or is not in its enum.
   */
  createProgram(
    rootFiles: readonly DocumentIdentifier[],
    compilerOptions: CompilerOptions,
  ): Program {
    this.guard.ensureAlive()
    const { program, approximations } = this.backend.createProgram(
      rootFiles,
      compilerOptions,
      this.options.defaults,
    )
    const explicit = approximations.filter(({ source }) => source === 'explicit')
    if (this.options.approximation === 'error' && explicit.length > 0) {
      program.dispose()
      throw new ApproximationError(explicit, this.bridge.backend.version)
    }
    this.approximations.set(program, approximations)
    return program
  }

  /**
   * Parses text into TypeScript 7.1's syntax tree without creating a program. The file need not
   * exist. Its name decides how the text is parsed, unless `scriptKind` does.
   *
   * @example
   * using file = api.createSourceFile('button.tsx', 'export const Button = () => <button />')
   * for (const statement of file.sourceFile.statements) console.log(statement.getText())
   *
   * @throws {TypeError} When the file name is empty or `scriptKind` is not in its enum.
   */
  createSourceFile(
    fileName: string,
    sourceText: string,
    options: CreateSourceFileOptions = {},
  ): RetainedSourceFile {
    this.guard.ensureAlive()
    const { scriptKind = ScriptKind.Unknown } = options
    if (fileName === '') throw new TypeError('fileName must not be empty')
    if (ScriptKind[scriptKind] === undefined)
      throw new TypeError(`invalid scriptKind ${scriptKind}`)
    return this.backend.createSourceFile(
      toFileName(fileName, this.currentDirectory),
      sourceText.replace(/^\uFEFF/, ''),
      scriptKind,
    )
  }

  /** Reads a file and parses it as `createSourceFile` does. Throws when it cannot be read. */
  createSourceFileFromFile(
    file: DocumentIdentifier,
    options?: CreateSourceFileOptions,
  ): RetainedSourceFile {
    this.guard.ensureAlive()
    const fileName = toFileName(file, this.currentDirectory)
    return this.createSourceFile(fileName, readSourceText(fileName), options)
  }

  /** Reads and parses a tsconfig file with the installed TypeScript's own rules. */
  parseConfigFile(file: DocumentIdentifier): ParsedCommandLine {
    this.guard.ensureAlive()
    return this.backend.parseConfigFile(file)
  }

  /**
   * Reads the JSON of a tsconfig file without interpreting it. A file that cannot be read
   * gives an `error` instead of throwing.
   */
  readConfigFile(file: DocumentIdentifier): ReadConfigFileResponse {
    this.guard.ensureAlive()
    return this.backend.readConfigFile(file)
  }

  /** Parses tsconfig text, which may have comments and trailing commas, without interpreting it. */
  parseConfigFileTextToJson(fileName: string, jsonText: string): ReadConfigFileResponse {
    this.guard.ensureAlive()
    return this.backend.parseConfigFileTextToJson(fileName, jsonText)
  }

  /**
   * Interprets the JSON of a tsconfig as `parseConfigFile` does with a file, including
   * `extends` and the search for files.
   *
   * @example
   * const { config } = api.readConfigFile('tsconfig.json')
   * const parsed = api.parseJsonConfigFileContent(
   *   { ...config, include: ['src'] },
   *   { configFileName: 'tsconfig.json' },
   * )
   */
  parseJsonConfigFileContent(json: unknown, options: JsonConfigFileLocation): ParsedCommandLine {
    this.guard.ensureAlive()
    if ((options.configDirectory === undefined) === (options.configFileName === undefined)) {
      throw new TypeError('exactly one of configDirectory or configFileName is required')
    }
    return this.backend.parseJsonConfigFileContent(json, options)
  }

  /**
   * Parses `tsc` command line arguments. The options keep the defaults of the installed
   * TypeScript, like those of `parseConfigFile`.
   *
   * @throws {UnavailableError} On TypeScript 7.0, whose API has no counterpart.
   */
  parseCommandLine(commandLine: readonly string[]): ParsedCommandLine {
    this.guard.ensureAlive()
    return this.backend.parseCommandLine(commandLine)
  }

  /**
   * Disposes every program this API created that is still alive, then releases the
   * backend. For TypeScript 7 this stops the compiler process.
   */
  close() {
    if (this.guard.markDisposed()) this.backend.close()
  }

  [disposeSymbol]() {
    this.close()
  }
}
