import type { Capability } from '../capability'
import type { Project } from '../checker'
import type { CompilerOptions } from '../compilerOptions'
import type { ConfigJson } from '../configJson'
import { createDisposeGuard } from '../disposeGuard'
import { disposeSymbol } from '../disposeSymbol'
import type { FormatCodeSettings } from '../formatCodeSettings'
import { guardChecker } from '../guardChecker'
import { lazy } from '../lazy'
import { optionsNamedIn, removedOptionCodes, unknownOptionCodes } from '../optionsNamedIn'
import { type DefaultsMode, markFromConfigFile, prepareConfigJson } from '../prepareConfigJson'
import type {
  DocumentIdentifier,
  JsonConfigFileLocation,
  ParsedCommandLine,
  Program,
  ReadConfigFileResponse,
} from '../program'
import { type ProgramRequest, programRequests } from '../programRequests'
import { rejectedOptionsError, wrongOptionType } from '../rejectedOptionsError'
import type { CreateSourceFileOptions, RetainedSourceFile } from '../retainedSourceFile'
import type { CaseSensitivity } from '../typescript71/enums/caseSensitivity.js'
import type { ScriptKind } from '../typescript71/enums/scriptKind.js'
import { unhonoredApproximations } from '../unhonoredApproximations'

/** The members of `typescript/sync` (TypeScript 7.1 and later) that the native backend uses. */
export type NativeTypeScript = {
  API: new (options: {
    cwd: string
  }) => {
    createProgram: (rootFiles: readonly DocumentIdentifier[], options: CompilerOptions) => Program
    createSourceFile: (
      fileName: string,
      sourceText: string,
      options: CreateSourceFileOptions,
    ) => RetainedSourceFile
    parseConfigFile: (file: DocumentIdentifier) => ParsedCommandLine
    parseJsonConfigFileContent: (
      json: unknown,
      options: JsonConfigFileLocation,
    ) => ParsedCommandLine
    readConfigFile: (file: DocumentIdentifier) => ReadConfigFileResponse
    parseConfigFileTextToJson: (fileName: string, jsonText: string) => ReadConfigFileResponse
    parseCommandLine: (commandLine: readonly string[]) => ParsedCommandLine
    getCanonicalFileName: (fileName: string) => string
    getCaseSensitivity: () => CaseSensitivity
    getEffectiveTypeRoots: (options: CompilerOptions) => readonly string[]
    getTsBuildInfoEmitOutputFilePath: (options: CompilerOptions) => string | undefined
    getDefaultFormatCodeSettings: () => FormatCodeSettings
    close: () => void
  }
}

const typeName = (value: unknown) => {
  if (value === null) return 'null'
  return Array.isArray(value) ? 'array' : typeof value
}

const optionTypeKey = (option: string, value: unknown) =>
  [option, typeName(value), ...(Array.isArray(value) ? new Set(value.map(typeName)) : [])].join(' ')

/**
 * The native backend: TypeScript 7.1 and later, whose API already has the bridge's
 * shape. Programs get the same dispose behavior and reported options as on the other
 * backends, and 7.1's own defaults are the latest ones.
 */
export const createNativeBackend = (
  ts: NativeTypeScript,
  currentDirectory: string,
  version: string,
) => {
  const api = new ts.API({ cwd: currentDirectory })
  const livePrograms = new Set<Program>()
  const knownOptions = new Map<string, boolean>()
  const acceptedTypes = new Set<string>()

  // 7.1's createProgram silently takes options it does not know and values of the wrong type, but
  // its tsconfig parser reports them, so each option is asked about once per type of its value.
  const learnOptions = (json: ConfigJson) => {
    const unasked = Object.entries(json).filter(
      ([option, value]) => !acceptedTypes.has(optionTypeKey(option, value)),
    )
    if (unasked.length === 0) return
    const { errors } = api.parseJsonConfigFileContent(
      { compilerOptions: Object.fromEntries(unasked), files: [] },
      { configDirectory: currentDirectory },
    )
    const wrongTypes = errors.filter(({ code }) => code === wrongOptionType)
    if (wrongTypes.length > 0) throw rejectedOptionsError(version, wrongTypes)
    const unknown = optionsNamedIn(errors, unknownOptionCodes)
    for (const [option, value] of unasked) {
      knownOptions.set(option, !unknown.has(option))
      acceptedTypes.add(optionTypeKey(option, value))
    }
  }

  const createProgram = (
    rootFiles: readonly DocumentIdentifier[],
    options: CompilerOptions,
    defaults: DefaultsMode | undefined,
  ) => {
    // Also rejects invalid enum values the way the other backends do; 7.1 panics on them.
    const prepared = prepareConfigJson(options, defaults)
    const { json, defaultKeys } = prepared
    // Set by parseConfigFile, never written in a tsconfig, so its parser calls them unknown.
    const { pathsBasePath: _paths, ...checkedJson } = json
    learnOptions(checkedJson)
    const unknown = new Set(Object.keys(checkedJson).filter((option) => !knownOptions.get(option)))
    // A spread copy keeps the symbol that marks options from parseConfigFile.
    const knownOptionsOnly: CompilerOptions = { ...options }
    for (const option of unknown) delete (knownOptionsOnly as Record<string, unknown>)[option]
    const native = api.createProgram(rootFiles, knownOptionsOnly)
    const compiledOptions: CompilerOptions = { ...prepared.defaults, ...knownOptionsOnly }
    const guard = createDisposeGuard('program')
    const { alive } = guard
    const dispose = () => {
      if (!guard.markDisposed()) return
      livePrograms.delete(program)
      native.dispose()
    }
    // 7.1's project holds its own program; the bridge's holds the wrapper with the guard.
    const project = lazy((): Project => {
      const { checker, currentDirectory } = native.getProject()
      return {
        program,
        checker: guardChecker(checker, guard.ensureAlive),
        configFileName: undefined,
        currentDirectory,
      }
    })
    const requests = Object.fromEntries(
      programRequests.map((method) => [
        method,
        alive((...args: unknown[]) => (native[method] as (...args: unknown[]) => unknown)(...args)),
      ]),
    ) as Pick<Program, ProgramRequest>
    const program: Program = {
      ...requests,
      getCurrentDirectory: () => native.getCurrentDirectory(),
      getCanonicalFileName: (fileName) => native.getCanonicalFileName(fileName),
      getNewLine: () => native.getNewLine(),
      getCompilerOptions: alive(() => compiledOptions),
      getRootFileNames: alive(() => native.getRootFileNames()),
      getProjectReferences: alive(() => native.getProjectReferences()),
      getProject: alive(project),
      dispose,
      [disposeSymbol]: dispose,
    }
    livePrograms.add(program)
    const removed = optionsNamedIn(native.getProgramDiagnostics(), removedOptionCodes)
    return {
      program,
      approximations: unhonoredApproximations(json, defaultKeys, new Set([...unknown, ...removed])),
    }
  }

  // 7.1 throws from `getCanonicalFileName` until another request has started the compiler.
  const startCompiler = lazy(() => api.getDefaultFormatCodeSettings())

  const withMarkedOptions = (parsed: ParsedCommandLine): ParsedCommandLine => ({
    ...parsed,
    options: markFromConfigFile(parsed.options),
  })

  return {
    createProgram,
    createSourceFile: (fileName: string, sourceText: string, scriptKind: ScriptKind) =>
      api.createSourceFile(fileName, sourceText, { scriptKind }),
    getCanonicalFileName: (fileName: string) => {
      startCompiler()
      return api.getCanonicalFileName(fileName)
    },
    getCaseSensitivity: () => {
      startCompiler()
      return api.getCaseSensitivity()
    },
    getEffectiveTypeRoots: (options: CompilerOptions) => api.getEffectiveTypeRoots(options),
    getTsBuildInfoEmitOutputFilePath: (options: CompilerOptions) =>
      api.getTsBuildInfoEmitOutputFilePath(options),
    getDefaultFormatCodeSettings: () => api.getDefaultFormatCodeSettings(),
    parseConfigFile: (file: DocumentIdentifier) => withMarkedOptions(api.parseConfigFile(file)),
    readConfigFile: (file: DocumentIdentifier) => api.readConfigFile(file),
    parseConfigFileTextToJson: (fileName: string, jsonText: string) =>
      api.parseConfigFileTextToJson(fileName, jsonText),
    parseJsonConfigFileContent: (json: unknown, options: JsonConfigFileLocation) =>
      withMarkedOptions(api.parseJsonConfigFileContent(json, options)),
    parseCommandLine: (commandLine: readonly string[]) =>
      withMarkedOptions(api.parseCommandLine(commandLine)),
    checkerCapability: (): Capability => 'native',
    close: () => {
      for (const program of livePrograms) program.dispose()
      api.close()
    },
  }
}
