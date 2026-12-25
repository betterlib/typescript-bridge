import type { Program } from './program'

/** The methods of a program that TypeScript 7.1 sends to its compiler. Its asynchronous API answers them with a Promise. */
export const programRequests = [
  'getSourceFileNames',
  'getSourceFile',
  'getSourceFileByPath',
  'isSourceFileFromExternalLibrary',
  'isSourceFileDefaultLibrary',
  'getConfigFileNames',
  'getConfigSourceFile',
  'getSyntacticDiagnostics',
  'getBindDiagnostics',
  'getSemanticDiagnostics',
  'getSuggestionDiagnostics',
  'getDeclarationDiagnostics',
  'getProgramDiagnostics',
  'getGlobalDiagnostics',
  'getConfigFileParsingDiagnostics',
] as const satisfies readonly (keyof Program)[]

export type ProgramRequest = (typeof programRequests)[number]
