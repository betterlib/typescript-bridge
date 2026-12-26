import { dirname } from 'node:path'
import { absolutizePaths } from '../absolutizePaths'
import { adaptConfigJson, type OptionSupport } from '../adaptConfigJson'
import type { Approximation } from '../approximation'
import { createClassicAst } from '../ast/classicAst'
import type { CheckerMethod, Project } from '../checker'
import type { CompilerOptions } from '../compilerOptions'
import { configFileFields } from '../configFileFields'
import { type ConfigJson, enumOptionNames } from '../configJson'
import { createApiHelpers } from '../createApiHelpers'
import { createProgramHelpers } from '../createProgramHelpers'
import type { Diagnostic } from '../diagnostic'
import { createDisposeGuard } from '../disposeGuard'
import { disposeSymbol } from '../disposeSymbol'
import { enumsByOption } from '../enumsByOption'
import { guardChecker } from '../guardChecker'
import { lazy } from '../lazy'
import { locateDiagnostics } from '../locateDiagnostics'
import {
  type DefaultsMode,
  isFromConfigFile,
  markFromConfigFile,
  prepareConfigJson,
} from '../prepareConfigJson'
import type {
  DocumentIdentifier,
  JsonConfigFileLocation,
  ParsedCommandLine,
  Program,
  ReadConfigFileResponse,
} from '../program'
import { rejectedOptionsError, wrongOptionType } from '../rejectedOptionsError'
import { toFileName } from '../toFileName'
import { toPlainJson } from '../toPlainJson'
import type { SourceFile } from '../typescript71/dist/ast/ast'
import { withoutUndefined } from '../withoutUndefined'
import { classicCheckerCapability, createClassicChecker } from './classicChecker'
import type {
  ClassicCompilerOptions,
  ClassicDiagnostic,
  ClassicMessageChain,
  ClassicProgram,
  ClassicReadConfigFileResult,
  ClassicSourceFile,
  ClassicTypeScript,
} from './classicTypeScript'

const enumNameAliases: Record<string, string> = {
  NodeJs: 'Node10',
  CarriageReturnLineFeed: 'CRLF',
  LineFeed: 'LF',
}

const classicEnums = (ts: ClassicTypeScript) =>
  ({
    target: ts.ScriptTarget,
    module: ts.ModuleKind,
    moduleResolution: ts.ModuleResolutionKind,
    jsx: ts.JsxEmit,
    newLine: ts.NewLineKind,
    moduleDetection: ts.ModuleDetectionKind,
  }) as const

const isEsModule = (module: unknown) =>
  ['es2015', 'es2020', 'es2022', 'esnext', 'preserve'].includes(String(module))

// Option '{0}' can only be specified on command line.
const commandLineOnlyOption = 6266

// TypeScript rejects these with `node10` resolution (TS5098), unless they are off.
const optionsNode10Rejects = [
  'customConditions',
  'resolvePackageJsonExports',
  'resolvePackageJsonImports',
]

// Before 6.0, `bundler` resolution is rejected unless `module` is an ES module kind.
// `node10` is the resolution 7.1's bundler behavior is closest to among the ones left.
const fitBundlerToModule = (json: ConfigJson, defaultKeys: ReadonlySet<string>, major: number) => {
  if (
    major >= 6 ||
    json.moduleResolution !== 'bundler' ||
    json.module === undefined ||
    isEsModule(json.module)
  ) {
    return { json, approximations: [] }
  }
  const rejected = optionsNode10Rejects.filter((option) => json[option])
  const replacements: ConfigJson = {
    moduleResolution: 'node10',
    ...Object.fromEntries(rejected.map((option) => [option, undefined])),
  }
  return {
    json: withoutUndefined({ ...json, ...replacements }),
    approximations: Object.entries(replacements).map(
      ([option, applied]): Approximation => ({
        option,
        source: defaultKeys.has(option) ? 'default' : 'explicit',
        requested: json[option],
        applied,
      }),
    ),
  }
}

// TypeScript 5.x reports TS5103 for an `ignoreDeprecations` value it does not know, such as
// the '6.0' of 6.x and 7.x. The installed version is asked, so this follows its own rules.
const invalidIgnoreDeprecations = 5103

const acceptsIgnoreDeprecations = (ts: ClassicTypeScript, value: string) =>
  !ts
    .createProgram({
      rootNames: [],
      options: { ignoreDeprecations: value, noLib: true },
      host: ts.createCompilerHost({}),
    })
    .getOptionsDiagnostics()
    .some(({ code }) => code === invalidIgnoreDeprecations)

// Values to try, in order, when the installed version rejects the requested one.
const ignoreDeprecationsFallbacks = ['5.0']

/**
 * Replaces an `ignoreDeprecations` value the installed TypeScript rejects with the first
 * fallback it accepts, or drops it. Options from a tsconfig keep the rejection, as `tsc` reports it.
 */
const fitIgnoreDeprecations = (
  ts: ClassicTypeScript,
  json: ConfigJson,
  defaultKeys: ReadonlySet<string>,
  fromConfigFile: boolean,
) => {
  const requested = json.ignoreDeprecations
  if (fromConfigFile || typeof requested !== 'string' || acceptsIgnoreDeprecations(ts, requested)) {
    return { json, approximations: [] }
  }
  const applied = ignoreDeprecationsFallbacks.find((value) => acceptsIgnoreDeprecations(ts, value))
  const approximation: Approximation = {
    option: 'ignoreDeprecations',
    source: defaultKeys.has('ignoreDeprecations') ? 'default' : 'explicit',
    requested,
    applied,
  }
  return {
    json: withoutUndefined({ ...json, ignoreDeprecations: applied }),
    approximations: [approximation],
  }
}

/** The classic backend: TypeScript 4.9 to 6.x, driven through the `ts` namespace in process. */
export const createClassicBackend = (ts: ClassicTypeScript, currentDirectory: string) => {
  const major = Number(ts.version.split('.')[0])
  const declarations = new Map(
    ts.optionDeclarations.map((declaration) => [declaration.name, declaration]),
  )
  // Not every version that declares an option as command-line only, such as `locale`, rejects
  // it elsewhere, so the version is asked. It checks this before the type of the value.
  const isRejectedOutsideCommandLine = (option: string) =>
    ts
      .convertCompilerOptionsFromJson({ [option]: true }, currentDirectory)
      .errors.some(({ code }) => code === commandLineOnlyOption)
  const support: OptionSupport = {
    has: (option) => declarations.has(option) && !isRejectedOutsideCommandLine(option),
    values: (option) => {
      const declaration = declarations.get(option)
      const type = declaration?.element?.type ?? declaration?.type
      return type instanceof Map ? [...type.keys()] : undefined
    },
    // Classic TypeScript always deduplicates packages that share a package id.
    builtIn: { deduplicatePackages: true },
  }
  const enums = classicEnums(ts)
  const ast = createClassicAst(ts)
  // An empty program, only to read which methods this version's checker has.
  const probeChecker = lazy(() =>
    ts
      .createProgram({ rootNames: [], options: { noLib: true }, host: ts.createCompilerHost({}) })
      .getTypeChecker(),
  )

  const fromClassicEnum = (option: (typeof enumOptionNames)[number], value: unknown) => {
    const bridgeEnum: Readonly<Record<string, number | string>> = enumsByOption[option]
    const classicEnum = enums[option]
    const name = Object.keys(classicEnum).find(
      (candidate) =>
        classicEnum[candidate] === value && (enumNameAliases[candidate] ?? candidate) in bridgeEnum,
    )
    if (name === undefined)
      throw new Error(`Unknown ${option} value ${String(value)} from TypeScript ${ts.version}.`)
    return bridgeEnum[enumNameAliases[name] ?? name]
  }

  const fromClassicOptions = (options: ClassicCompilerOptions) => {
    const { pathsBasePath, paths, ...rest } = options
    // A tsconfig value the installed TypeScript rejects parses to `undefined`, with the
    // rejection already in the parse errors.
    const converted: Record<string, unknown> = Object.fromEntries(
      Object.entries(rest).flatMap(([option, value]) =>
        value === undefined
          ? []
          : [
              [
                option,
                (enumOptionNames as readonly string[]).includes(option)
                  ? fromClassicEnum(option as (typeof enumOptionNames)[number], value)
                  : value,
              ],
            ],
      ),
    )
    // Without a `baseUrl`, classic TypeScript resolves `paths` against `pathsBasePath`, which
    // has no 7.1 counterpart. Absolute mappings resolve the same way without it.
    if (paths && typeof paths === 'object' && !Array.isArray(paths)) {
      const base = typeof pathsBasePath === 'string' ? pathsBasePath : currentDirectory
      converted.paths = absolutizePaths(
        paths as Record<string, unknown>,
        rest.baseUrl === undefined ? base : undefined,
      )
    }
    return converted as CompilerOptions
  }

  const toClassicOptions = (json: ConfigJson, configFilePath: unknown) => {
    const { options, errors } = ts.convertCompilerOptionsFromJson(json, currentDirectory)
    const rejections = configDiagnostics(options, errors)
    if (rejections.length > 0) throw rejectedOptionsError(ts.version, rejections)
    return configFilePath === undefined ? options : { ...options, configFilePath }
  }

  const chainToDiagnostics = (
    chain: readonly ClassicMessageChain[] | undefined,
    location: Pick<Diagnostic, 'fileName' | 'pos' | 'end'>,
  ): Diagnostic[] | undefined =>
    chain?.map((link) =>
      withoutUndefined({
        ...location,
        code: link.code,
        category: link.category as Diagnostic['category'],
        text: link.messageText,
        messageChain: chainToDiagnostics(link.next, location),
      }),
    )

  // TypeScript 7.1 places diagnostics without a location, such as option errors, at -1.
  const toDiagnostic = (diagnostic: ClassicDiagnostic): Diagnostic => {
    const pos = diagnostic.start ?? -1
    const end = diagnostic.start === undefined ? -1 : pos + (diagnostic.length ?? 0)
    const fileName = diagnostic.file?.fileName
    const head = typeof diagnostic.messageText === 'string' ? undefined : diagnostic.messageText
    return withoutUndefined({
      fileName,
      pos,
      end,
      code: diagnostic.code,
      category: diagnostic.category as Diagnostic['category'],
      source: diagnostic.source,
      text: head === undefined ? (diagnostic.messageText as string) : head.messageText,
      reportsUnnecessary: diagnostic.reportsUnnecessary === undefined ? undefined : true,
      reportsDeprecated: diagnostic.reportsDeprecated === undefined ? undefined : true,
      messageChain: chainToDiagnostics(head?.next, { fileName, pos, end }),
      relatedInformation: diagnostic.relatedInformation?.map(toDiagnostic),
    })
  }

  const fromClassicDiagnostics = (diagnostics: readonly ClassicDiagnostic[]) => {
    const texts = new Map<string, string>()
    const collectTexts = (diagnostic: ClassicDiagnostic) => {
      if (diagnostic.file !== undefined) texts.set(diagnostic.file.fileName, diagnostic.file.text)
      diagnostic.relatedInformation?.forEach(collectTexts)
    }
    diagnostics.forEach(collectTexts)
    return locateDiagnostics(diagnostics.map(toDiagnostic), (fileName) => texts.get(fileName))
  }

  const helpers = createApiHelpers(currentDirectory, () => ts.sys.useCaseSensitiveFileNames)
  const livePrograms = new Set<Program>()
  // Parsed default library files, shared across programs of this API instance and released by
  // close(). Only TypeScript's own document registry key is used: releasing a file in a
  // DocumentRegistry when a program is disposed drops its refcount to zero and evicts it before
  // the next program can reuse it, and using the key directly avoids IScriptSnapshot and
  // jsDocParsingMode assertion coupling.
  const documentRegistry = ts.createDocumentRegistry(
    ts.sys.useCaseSensitiveFileNames,
    currentDirectory,
  )
  const defaultLibFiles = new Map<string, ClassicSourceFile>()

  const wrapProgram = (program: ClassicProgram, compiledOptions: CompilerOptions): Program => {
    const guard = createDisposeGuard('program')
    const { alive } = guard
    const sourceFileOf = (file: DocumentIdentifier) => {
      const fileName = toFileName(file, currentDirectory)
      const sourceFile = program.getSourceFile(fileName)
      if (sourceFile === undefined) throw new Error(`source file not found: ${fileName}`)
      return sourceFile
    }
    const sourceFilesOf = (file: DocumentIdentifier | readonly DocumentIdentifier[] | undefined) =>
      file === undefined ? undefined : (Array.isArray(file) ? file : [file]).map(sourceFileOf)
    const perFile =
      (collect: (sourceFile?: ClassicSourceFile) => readonly ClassicDiagnostic[]) =>
      (file?: DocumentIdentifier | readonly DocumentIdentifier[]) => {
        guard.ensureAlive()
        const sourceFiles = sourceFilesOf(file)
        const diagnostics =
          sourceFiles === undefined
            ? collect()
            : sourceFiles.flatMap((sourceFile) => collect(sourceFile))
        return fromClassicDiagnostics(diagnostics)
      }
    const whole = (collect: () => readonly ClassicDiagnostic[]) =>
      alive(() => fromClassicDiagnostics(collect()))
    const dispose = () => {
      if (guard.markDisposed()) livePrograms.delete(wrapped)
    }
    const project = lazy(
      (): Project => ({
        program: wrapped,
        checker: guardChecker(
          createClassicChecker(ts, program.getTypeChecker(), ast, sourceFileOf, guard.ensureAlive),
          guard.ensureAlive,
        ),
        configFileName: undefined,
        currentDirectory,
      }),
    )
    // Binding a file alone leaves the checker and the other files unbound, so callers that only read the AST do not pay for them.
    const bound = (sourceFile: ClassicSourceFile) => {
      ts.bindSourceFile(sourceFile, program.getCompilerOptions())
      return sourceFile
    }
    // By name, since the source file may come from another program, as 7.1 allows.
    const testFile = (test: (sourceFile: ClassicSourceFile) => boolean) =>
      alive(({ fileName }: SourceFile) => {
        const sourceFile = program.getSourceFile(fileName)
        return sourceFile !== undefined && test(sourceFile)
      })
    const getSourceFile = alive((file: DocumentIdentifier) => {
      const sourceFile = program.getSourceFile(toFileName(file, currentDirectory))
      // The binder sets `commonJsModuleIndicator`.
      return sourceFile && ast.wrapSourceFile(bound(sourceFile))
    })
    const wrapped: Program = {
      ...createProgramHelpers(compiledOptions, getSourceFile, helpers.getCanonicalFileName, guard),
      getCurrentDirectory: () => currentDirectory,
      getCompilerOptions: alive(() => compiledOptions),
      getRootFileNames: alive(() => program.getRootFileNames()),
      getSourceFileNames: alive(() =>
        program.getSourceFiles().map((sourceFile) => sourceFile.fileName),
      ),
      getSourceFile,
      isSourceFileFromExternalLibrary: testFile((file) =>
        program.isSourceFileFromExternalLibrary(file),
      ),
      isSourceFileDefaultLibrary: testFile((file) => program.isSourceFileDefaultLibrary(file)),
      getSyntacticDiagnostics: perFile((sourceFile) => program.getSyntacticDiagnostics(sourceFile)),
      getBindDiagnostics: perFile((sourceFile) =>
        (sourceFile === undefined ? program.getSourceFiles() : [sourceFile]).flatMap(
          (each) => bound(each).bindDiagnostics,
        ),
      ),
      getSemanticDiagnostics: perFile((sourceFile) => program.getSemanticDiagnostics(sourceFile)),
      // Classic programs only answer suggestions per file, so "all files" is collected file by file.
      getSuggestionDiagnostics: perFile((sourceFile) =>
        sourceFile === undefined
          ? program.getSourceFiles().flatMap((each) => program.getSuggestionDiagnostics(each))
          : program.getSuggestionDiagnostics(sourceFile),
      ),
      getDeclarationDiagnostics: perFile((sourceFile) =>
        program.getDeclarationDiagnostics(sourceFile),
      ),
      getProgramDiagnostics: whole(() => program.getOptionsDiagnostics()),
      getGlobalDiagnostics: whole(() => program.getGlobalDiagnostics()),
      getConfigFileParsingDiagnostics: whole(() => program.getConfigFileParsingDiagnostics()),
      getProject: alive(project),
      dispose,
      [disposeSymbol]: dispose,
    }
    livePrograms.add(wrapped)
    return wrapped
  }

  const createProgram = (
    rootFiles: readonly DocumentIdentifier[],
    options: CompilerOptions,
    defaults: DefaultsMode | undefined,
  ) => {
    const prepared = prepareConfigJson(options, defaults)
    const adapted = adaptConfigJson(prepared.json, prepared.defaultKeys, support)
    const deprecations = fitIgnoreDeprecations(
      ts,
      adapted.json,
      prepared.defaultKeys,
      isFromConfigFile(options),
    )
    const fitted = fitBundlerToModule(deprecations.json, prepared.defaultKeys, major)
    const classicOptions = toClassicOptions(fitted.json, options.configFilePath)
    const host = ts.createCompilerHost(classicOptions)
    host.getCurrentDirectory = () => currentDirectory
    // Only the installed TypeScript's own lib.*.d.ts files are cached, never a declaration file
    // from the program being checked.
    const defaultLibLocation =
      host.getDefaultLibLocation?.() ?? dirname(host.getDefaultLibFileName(classicOptions))
    let defaultLibDirectory = helpers.getCanonicalFileName(defaultLibLocation.replaceAll('\\', '/'))
    while (defaultLibDirectory.endsWith('/')) defaultLibDirectory = defaultLibDirectory.slice(0, -1)
    const bucket = documentRegistry.getKeyForCompilationSettings(classicOptions)
    const { getSourceFile } = host
    host.getSourceFile = (fileName, languageVersionOrOptions, onError, shouldCreateNew) => {
      const name = helpers.getCanonicalFileName(fileName.replaceAll('\\', '/'))
      const base = name.slice(defaultLibDirectory.length + 1)
      const isDefaultLib =
        !shouldCreateNew &&
        name.startsWith(`${defaultLibDirectory}/`) &&
        !base.includes('/') &&
        (base === 'lib.d.ts' || (base.startsWith('lib.') && base.endsWith('.d.ts')))
      if (!isDefaultLib)
        return getSourceFile(fileName, languageVersionOrOptions, onError, shouldCreateNew)
      const parse =
        typeof languageVersionOrOptions === 'number'
          ? languageVersionOrOptions
          : [
              languageVersionOrOptions.languageVersion,
              languageVersionOrOptions.impliedNodeFormat,
              languageVersionOrOptions.jsDocParsingMode,
            ].join('|')
      const key = `${bucket}\0${parse}\0${name}`
      const cached = defaultLibFiles.get(key)
      if (cached !== undefined) return cached
      let failed = false
      const parsed = getSourceFile(
        fileName,
        languageVersionOrOptions,
        (message) => {
          failed = true
          onError?.(message)
        },
        shouldCreateNew,
      )
      if (parsed !== undefined && !failed) defaultLibFiles.set(key, parsed)
      return parsed
    }
    const program = ts.createProgram({
      rootNames: rootFiles.map((file) => toFileName(file, currentDirectory)),
      options: classicOptions,
      host,
    })
    return {
      program: wrapProgram(program, fromClassicOptions(classicOptions)),
      approximations: [
        ...adapted.approximations,
        ...deprecations.approximations,
        ...fitted.approximations,
      ],
    }
  }

  const configDiagnostics = (
    options: ClassicCompilerOptions,
    errors: readonly ClassicDiagnostic[],
  ) => {
    const diagnostics = fromClassicDiagnostics(errors)
    // Some classic versions accept an array as an object. Others already report TS5024.
    if (
      Array.isArray(options.paths) &&
      !diagnostics.some(({ code, text }) => code === wrongOptionType && text.includes("'paths'"))
    ) {
      diagnostics.push({
        code: wrongOptionType,
        category: 1,
        text: "Compiler option 'paths' requires a value of type object.",
        pos: -1,
        end: -1,
      })
    }
    return diagnostics
  }

  const parseConfigFile = (file: DocumentIdentifier): ParsedCommandLine => {
    const configFileName = toFileName(file, currentDirectory)
    const parsed = ts.getParsedCommandLineOfConfigFile(configFileName, undefined, {
      ...ts.sys,
      getCurrentDirectory: () => currentDirectory,
      onUnRecoverableConfigFileDiagnostic: () => {},
    })
    // Classic TypeScript only gives up when the file cannot be read. 7.1 throws for that,
    // while problems inside a readable file, such as a missing `extends`, stay errors.
    if (parsed === undefined) throw new Error(`could not read file "${configFileName}"`)
    return withoutUndefined({
      fileNames: parsed.fileNames,
      options: markFromConfigFile(fromClassicOptions(parsed.options)),
      errors: configDiagnostics(parsed.options, parsed.errors),
      ...configFileFields(toPlainJson(parsed.raw), configFileName),
    })
  }

  const toReadConfigFileResponse = ({
    config,
    error,
  }: ClassicReadConfigFileResult): ReadConfigFileResponse =>
    withoutUndefined({
      config: toPlainJson(config ?? {}),
      error: error && fromClassicDiagnostics([error])[0],
    })

  const parseJsonConfigFileContent = (
    json: unknown,
    { configFileName, configDirectory }: JsonConfigFileLocation,
  ): ParsedCommandLine => {
    const namedFile =
      configFileName === undefined ? undefined : toFileName(configFileName, currentDirectory)
    const directory =
      namedFile === undefined
        ? toFileName(configDirectory as string, currentDirectory)
        : dirname(namedFile)
    // The function that takes JSON writes `compileOnSave` into it, and so never inherits it.
    // The one that takes a parsed file does neither.
    const sourceFile = ts.parseJsonText(
      namedFile ?? `${directory}/tsconfig.json`,
      JSON.stringify(json ?? {}),
    )
    const parsed = ts.parseJsonSourceFileConfigFileContent(
      sourceFile,
      ts.sys,
      directory,
      undefined,
      namedFile,
    )
    const errors = parsed.errors.map((error) =>
      error.file === sourceFile
        ? { ...error, file: undefined, start: undefined, length: undefined }
        : error,
    )
    return withoutUndefined({
      fileNames: parsed.fileNames,
      options: markFromConfigFile(fromClassicOptions(parsed.options)),
      errors: configDiagnostics(parsed.options, errors),
      ...configFileFields(toPlainJson(parsed.raw), sourceFile.fileName),
    })
  }

  const parseCommandLine = (commandLine: readonly string[]): ParsedCommandLine => {
    const { fileNames, options, errors } = ts.parseCommandLine(commandLine, (fileName) =>
      ts.sys.readFile(toFileName(fileName, currentDirectory)),
    )
    const absolute = (path: unknown) =>
      typeof path === 'string' ? toFileName(path, currentDirectory) : path
    // Classic TypeScript leaves paths as they were typed; 7.1 makes them absolute.
    const withAbsolutePaths = Object.fromEntries(
      Object.entries(options).flatMap(([option, value]) => {
        // An option without its value, which is among the errors.
        if (value === '' || Number.isNaN(value)) return []
        const declaration = declarations.get(option)
        if (declaration?.isFilePath) return [[option, absolute(value)]]
        return declaration?.element?.isFilePath && Array.isArray(value)
          ? [[option, value.map(absolute)]]
          : [[option, value]]
      }),
    )
    return {
      fileNames: fileNames.map((fileName) => toFileName(fileName, currentDirectory)),
      options: markFromConfigFile(fromClassicOptions(withAbsolutePaths)),
      errors: fromClassicDiagnostics(errors),
    }
  }

  return {
    createProgram,
    ...helpers,
    parseConfigFile,
    readConfigFile: (file: DocumentIdentifier) =>
      toReadConfigFileResponse(
        ts.readConfigFile(toFileName(file, currentDirectory), ts.sys.readFile),
      ),
    parseConfigFileTextToJson: (fileName: string, jsonText: string) =>
      toReadConfigFileResponse(
        ts.parseConfigFileTextToJson(toFileName(fileName, currentDirectory), jsonText),
      ),
    parseJsonConfigFileContent,
    parseCommandLine,
    checkerCapability: (method: CheckerMethod) => classicCheckerCapability(probeChecker(), method),
    close: () => {
      for (const program of livePrograms) program.dispose()
      defaultLibFiles.clear()
    },
  }
}
