import type { Project } from './checker'
import type { CompilerOptions } from './compilerOptions'
import type { Diagnostic } from './diagnostic'
import type { disposeSymbol } from './disposeSymbol'
import type { SourceFile } from './typescript71/dist/ast/ast'

/** A file name (absolute, or relative to the API's current directory) or a document URI. */
export type DocumentIdentifier = string | { uri: string }

type FileDiagnostics = (
  file?: DocumentIdentifier | readonly DocumentIdentifier[],
) => readonly Diagnostic[]

/**
 * A compiled program, with the method names and results of TypeScript 7.1's `Program`.
 *
 * Release it with `dispose()` or a `using` declaration once it is no longer needed.
 * Closing the API that created it disposes it too.
 * After that every method throws, except `getCurrentDirectory`, `getCanonicalFileName` and `getNewLine`, which keep answering as in TypeScript 7.1, so that the program can still be the host that formats its diagnostics.
 */
export type Program = {
  getCurrentDirectory: () => string
  /** The form in which TypeScript compares file names: in lower case on a case-insensitive file system. */
  getCanonicalFileName: (fileName: string) => string
  /** The line break that the `newLine` option asks for, which is `\n` by default on every platform. */
  getNewLine: () => string
  /** The options the backend compiled with, after defaults were filled in and approximations applied. */
  getCompilerOptions: () => CompilerOptions
  getRootFileNames: () => readonly string[]
  /** Always `undefined`: `createProgram` takes no references, and neither does TypeScript 7.1's. */
  getProjectReferences: () => readonly ProjectReference[] | undefined
  /** Always empty, as in TypeScript 7.1: a program from `createProgram` belongs to no tsconfig. */
  getConfigFileNames: () => readonly string[]
  /** Always `undefined`, for the same reason. */
  getConfigSourceFile: (file: DocumentIdentifier) => SourceFile | undefined
  getSourceFileNames: () => readonly string[]
  /**
   * The syntax tree of a file in the program, with TypeScript 7.1's node shapes and
   * `SyntaxKind` values whatever TypeScript is installed.
   */
  getSourceFile: (file: DocumentIdentifier) => SourceFile | undefined
  /** Like `getSourceFile`, for the `path` of a source file. */
  getSourceFileByPath: (path: string) => SourceFile | undefined
  /** Whether the file was found by looking for a package in `node_modules`. */
  isSourceFileFromExternalLibrary: (file: SourceFile) => boolean
  /** Whether the file is part of TypeScript's own library, such as `lib.es5.d.ts`. */
  isSourceFileDefaultLibrary: (file: SourceFile) => boolean
  getSyntacticDiagnostics: FileDiagnostics
  /** Diagnostics from binding names to their declarations, such as duplicate ones. The semantic diagnostics include those that no comment such as `@ts-ignore` suppresses. */
  getBindDiagnostics: FileDiagnostics
  getSemanticDiagnostics: FileDiagnostics
  getSuggestionDiagnostics: FileDiagnostics
  getDeclarationDiagnostics: FileDiagnostics
  /** Diagnostics for the program as a whole, such as invalid compiler option combinations. */
  getProgramDiagnostics: () => readonly Diagnostic[]
  getGlobalDiagnostics: () => readonly Diagnostic[]
  getConfigFileParsingDiagnostics: () => readonly Diagnostic[]
  /** The program with its type checker. The checker's methods throw once the program is disposed. */
  getProject: () => Project
  dispose: () => void
  [disposeSymbol]: () => void
}

/** A project that a tsconfig lists in `references`. */
export type ProjectReference = {
  /** Absolute path of the referenced tsconfig file, or of the directory that holds it. */
  path: string
  /** The path as the tsconfig has it. */
  originalPath?: string | undefined
  circular?: boolean | undefined
}

/** How an editor should download type declarations, from `typeAcquisition` in a tsconfig. */
export type TypeAcquisition = {
  enable?: boolean | undefined
  include?: readonly string[] | undefined
  exclude?: readonly string[] | undefined
  disableFilenameBasedTypeAcquisition?: boolean | undefined
}

/** The result of `readConfigFile` and `parseConfigFileTextToJson`. */
export type ReadConfigFileResponse = {
  /** The JSON as written, without what it extends. An empty object if nothing could be read. */
  config: unknown
  /** The first problem with reading the file or with its syntax. */
  error?: Diagnostic | undefined
}

/** Where the JSON passed to `parseJsonConfigFileContent` belongs, which its relative paths start from. */
export type JsonConfigFileLocation =
  | { configDirectory: string; configFileName?: never }
  | { configFileName: DocumentIdentifier; configDirectory?: never }

/** The result of `parseConfigFile` and its relatives, with the fields of TypeScript 7.1's `ParsedCommandLine`. */
export type ParsedCommandLine = {
  fileNames: readonly string[]
  /**
   * The project's options. Passing this object, or a spread copy of it, to
   * `createProgram` keeps the defaults of the installed TypeScript version, so the
   * program matches what that version's `tsc` would build. A copy made with
   * `structuredClone` or JSON does so too if it has a `configFilePath`, which
   * `parseJsonConfigFileContent` leaves out when it is given a `configDirectory`.
   * For such options, set `defaults: 'native'` in the API options.
   */
  options: CompilerOptions
  errors: readonly Diagnostic[]
  /**
   * The JSON of the tsconfig, with the `files`, `include`, `exclude` and `compileOnSave`
   * it inherits through `extends`. For `parseCommandLine`, only TypeScript 7.1 gives a value.
   */
  raw?: unknown
  compileOnSave?: boolean | undefined
  /** The `references` of the tsconfig itself; `extends` does not inherit them. */
  projectReferences?: readonly ProjectReference[] | undefined
  typeAcquisition?: TypeAcquisition | undefined
}

/** A parsed tsconfig together with its absolute file name. */
export type ConfiguredProject = ParsedCommandLine & { configFileName: string }
