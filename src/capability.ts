import type { BackendKind } from './backend/loadBackend'
import type { CheckerMethod } from './checker'
import { checkerMethods } from './checkerMethodKinds'
import { unreachable } from './unreachable'

/**
 * How a feature is provided on the current backend:
 * `native` comes from the installed TypeScript with the same meaning as in 7.1,
 * `emulated` is rebuilt from other parts of it with documented limits,
 * `unavailable` cannot be provided and throws when used.
 */
export type Capability = 'native' | 'emulated' | 'unavailable'

const programFeatures = [
  'createProgram',
  'createSourceFile',
  'createSourceFileFromFile',
  'parseConfigFile',
  'readConfigFile',
  'parseConfigFileTextToJson',
  'parseJsonConfigFileContent',
  'parseCommandLine',
  'getCanonicalFileName',
  'getCaseSensitivity',
  'getEffectiveTypeRoots',
  'getTsBuildInfoEmitOutputFilePath',
  'getDefaultFormatCodeSettings',
  'syntacticDiagnostics',
  'bindDiagnostics',
  'semanticDiagnostics',
  'suggestionDiagnostics',
  'declarationDiagnostics',
  'programDiagnostics',
  'globalDiagnostics',
  'configFileParsingDiagnostics',
  'getSourceFile',
  'getProject',
] as const
type ProgramFeature = (typeof programFeatures)[number]

/** A checker method, as `checker.<method>`. Which ones a backend has depends on the installed version. */
export type CheckerFeature = `checker.${CheckerMethod}`
export type Feature = ProgramFeature | CheckerFeature

export const features: readonly Feature[] = [
  ...programFeatures,
  ...checkerMethods.map((method): CheckerFeature => `checker.${method}`),
]

const knownFeatures = new Set<string>(features)

export const isFeature = (value: unknown): value is Feature =>
  typeof value === 'string' && knownFeatures.has(value)

export const checkerMethodOf = (feature: Feature) =>
  feature.startsWith('checker.') ? (feature.slice('checker.'.length) as CheckerMethod) : undefined

const classicCapability = (feature: ProgramFeature): Capability => {
  switch (feature) {
    case 'createProgram':
    case 'parseConfigFile':
    case 'readConfigFile':
    case 'parseConfigFileTextToJson':
    case 'parseJsonConfigFileContent':
    case 'parseCommandLine':
    case 'syntacticDiagnostics':
    case 'bindDiagnostics':
    case 'semanticDiagnostics':
    case 'suggestionDiagnostics':
    case 'declarationDiagnostics':
    case 'globalDiagnostics':
    case 'configFileParsingDiagnostics':
      return 'native'
    // Built from the compiler options diagnostics, which is what 7.1 reports there too.
    case 'programDiagnostics':
    // Classic TypeScript has them, but leaves relative paths and differs in some cases.
    case 'getCanonicalFileName':
    case 'getCaseSensitivity':
    case 'getEffectiveTypeRoots':
    case 'getTsBuildInfoEmitOutputFilePath':
    case 'getDefaultFormatCodeSettings':
    // The AST and checker are wrapped into the 7.1 shape.
    case 'createSourceFile':
    case 'createSourceFileFromFile':
    case 'getSourceFile':
    case 'getProject':
      return 'emulated'
    default:
      return unreachable(feature)
  }
}

const unstableCapability = (feature: ProgramFeature): Capability => {
  switch (feature) {
    // Built through an in-memory tsconfig, because the 7.0 API only opens config files.
    case 'createProgram':
    // Option errors of that tsconfig are moved here, and the config file has none left.
    case 'programDiagnostics':
    case 'configFileParsingDiagnostics':
    // 7.0 parses without errors; they are read from the project opened from the file.
    case 'parseConfigFile':
    // 7.0 only parses files, so the JSON is parsed here or given to it as an in-memory file.
    case 'readConfigFile':
    case 'parseConfigFileTextToJson':
    case 'parseJsonConfigFileContent':
    // Its API has none of them, but they only depend on their arguments.
    case 'getCanonicalFileName':
    case 'getCaseSensitivity':
    case 'getEffectiveTypeRoots':
    case 'getTsBuildInfoEmitOutputFilePath':
    case 'getDefaultFormatCodeSettings':
    // The AST and checker are wrapped into the 7.1 shape.
    case 'getSourceFile':
    case 'getProject':
    // Parsed as an in-memory file of a program of its own.
    case 'createSourceFile':
    case 'createSourceFileFromFile':
      return 'emulated'
    case 'parseCommandLine':
      return 'unavailable'
    case 'syntacticDiagnostics':
    case 'bindDiagnostics':
    case 'semanticDiagnostics':
    case 'suggestionDiagnostics':
    case 'declarationDiagnostics':
    case 'globalDiagnostics':
      return 'native'
    default:
      return unreachable(feature)
  }
}

export const capabilityOf = (kind: BackendKind, feature: ProgramFeature): Capability => {
  switch (kind) {
    case 'classic':
      return classicCapability(feature)
    case 'unstable':
      return unstableCapability(feature)
    case 'native':
      return 'native'
    default:
      return unreachable(kind)
  }
}
