import type { ClassicAstTypeScript } from '../ast/classicAst'
import type { ForeignNode } from '../ast/createForeignAst'
import type { ClassicCheckerTypeScript, ClassicTypeChecker } from './classicChecker'

/**
 * The members of the `typescript` module (versions 4.9 to 6.x) that the classic
 * backend uses. Declared here instead of importing `typescript`'s own types, which
 * describe a single version and must not reach the bridge's public types.
 */
export type ClassicTypeScript = ClassicAstTypeScript &
  ClassicCheckerTypeScript & {
    version: string
    sys: ClassicSystem
    optionDeclarations: readonly {
      name: string
      type: unknown
      isFilePath?: boolean
      element?: { type: unknown; isFilePath?: boolean }
    }[]
    ScriptTarget: Record<string, string | number>
    ModuleKind: Record<string, string | number>
    ModuleResolutionKind: Record<string, string | number>
    JsxEmit: Record<string, string | number>
    NewLineKind: Record<string, string | number>
    ModuleDetectionKind: Record<string, string | number>
    convertCompilerOptionsFromJson: (
      json: unknown,
      basePath: string,
    ) => { options: ClassicCompilerOptions; errors: readonly ClassicDiagnostic[] }
    getParsedCommandLineOfConfigFile: (
      configFileName: string,
      optionsToExtend: ClassicCompilerOptions | undefined,
      host: ClassicParseConfigFileHost,
    ) => ClassicParsedCommandLine | undefined
    readConfigFile: (
      fileName: string,
      readFile: ClassicSystem['readFile'],
    ) => ClassicReadConfigFileResult
    parseConfigFileTextToJson: (fileName: string, jsonText: string) => ClassicReadConfigFileResult
    parseJsonText: (fileName: string, sourceText: string) => ClassicSourceFile
    bindSourceFile: (sourceFile: ClassicSourceFile, options: ClassicCompilerOptions) => void
    parseJsonSourceFileConfigFileContent: (
      sourceFile: ClassicSourceFile,
      host: ClassicSystem,
      basePath: string,
      existingOptions: ClassicCompilerOptions | undefined,
      configFileName: string | undefined,
    ) => ClassicParsedCommandLine
    parseCommandLine: (
      commandLine: readonly string[],
      readFile: ClassicSystem['readFile'],
    ) => ClassicParsedCommandLine
    createCompilerHost: (options: ClassicCompilerOptions) => ClassicCompilerHost
    createDocumentRegistry: (
      useCaseSensitiveFileNames: boolean,
      currentDirectory: string,
    ) => ClassicDocumentRegistry
    createProgram: (options: {
      rootNames: readonly string[]
      options: ClassicCompilerOptions
      host: ClassicCompilerHost
      configFileParsingDiagnostics?: readonly ClassicDiagnostic[]
    }) => ClassicProgram
  }

export type ClassicCompilerOptions = Record<string, unknown>

export type ClassicSystem = {
  getCurrentDirectory: () => string
  useCaseSensitiveFileNames: boolean
  readFile: (path: string) => string | undefined
  fileExists: (path: string) => boolean
  readDirectory: (...args: never[]) => string[]
}

export type ClassicParseConfigFileHost = ClassicSystem & {
  onUnRecoverableConfigFileDiagnostic: (diagnostic: ClassicDiagnostic) => void
}

export type ClassicSourceFileOptions =
  | number
  | {
      languageVersion: number
      impliedNodeFormat?: number
      jsDocParsingMode?: number
    }

export type ClassicCompilerHost = {
  getCurrentDirectory: () => string
  getSourceFile: (
    fileName: string,
    languageVersionOrOptions: ClassicSourceFileOptions,
    onError?: (message: string) => void,
    shouldCreateNewSourceFile?: boolean,
  ) => ClassicSourceFile | undefined
  getDefaultLibFileName: (options: ClassicCompilerOptions) => string
  getDefaultLibLocation?: () => string
}

/** Only the key is used: it names the options TypeScript itself shares a source file over. */
export type ClassicDocumentRegistry = {
  getKeyForCompilationSettings: (options: ClassicCompilerOptions) => string
}

export type ClassicParsedCommandLine = {
  fileNames: string[]
  options: ClassicCompilerOptions
  errors: ClassicDiagnostic[]
  raw?: unknown
  compileOnSave?: boolean
  projectReferences?: readonly unknown[]
}

export type ClassicReadConfigFileResult = { config?: unknown; error?: ClassicDiagnostic }

export type ClassicSourceFile = ForeignNode & {
  fileName: string
  text: string
  endOfFileToken: ForeignNode & { getSourceFile: () => ClassicSourceFile }
  getSourceFile: () => ClassicSourceFile
  /** Set once the file is bound. */
  bindDiagnostics: readonly ClassicDiagnostic[]
}

export type ClassicMessageChain = {
  messageText: string
  category: number
  code: number
  next?: ClassicMessageChain[]
}

export type ClassicDiagnostic = {
  file: ClassicSourceFile | undefined
  start: number | undefined
  length: number | undefined
  messageText: string | ClassicMessageChain
  category: number
  code: number
  source?: string
  reportsUnnecessary?: object
  reportsDeprecated?: object
  relatedInformation?: ClassicDiagnostic[]
}

export type ClassicProgram = {
  getCurrentDirectory: () => string
  getCompilerOptions: () => ClassicCompilerOptions
  getRootFileNames: () => readonly string[]
  getSourceFiles: () => readonly ClassicSourceFile[]
  getSourceFile: (fileName: string) => ClassicSourceFile | undefined
  isSourceFileFromExternalLibrary: (sourceFile: ClassicSourceFile) => boolean
  isSourceFileDefaultLibrary: (sourceFile: ClassicSourceFile) => boolean
  getSyntacticDiagnostics: (sourceFile?: ClassicSourceFile) => readonly ClassicDiagnostic[]
  getSemanticDiagnostics: (sourceFile?: ClassicSourceFile) => readonly ClassicDiagnostic[]
  getSuggestionDiagnostics: (sourceFile: ClassicSourceFile) => readonly ClassicDiagnostic[]
  getDeclarationDiagnostics: (sourceFile?: ClassicSourceFile) => readonly ClassicDiagnostic[]
  getGlobalDiagnostics: () => readonly ClassicDiagnostic[]
  getOptionsDiagnostics: () => readonly ClassicDiagnostic[]
  getConfigFileParsingDiagnostics: () => readonly ClassicDiagnostic[]
  getTypeChecker: () => ClassicTypeChecker
}
