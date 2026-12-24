import type { CompilerOptions } from './compilerOptions'
import type { DisposeGuard } from './disposeGuard'
import { NewLineKind } from './enums'
import type { Program } from './program'

/** The members of the TypeScript 7.1 `Program` that TypeScript is not needed for, for versions that lack them. */
export const createProgramHelpers = (
  { newLine }: CompilerOptions,
  getSourceFile: Program['getSourceFile'],
  getCanonicalFileName: Program['getCanonicalFileName'],
  { alive }: DisposeGuard,
) => ({
  getCanonicalFileName,
  getNewLine: () => (newLine === NewLineKind.CRLF ? '\r\n' : '\n'),
  // `createProgram` takes files and options, so 7.1 knows of no tsconfig either.
  getProjectReferences: alive(() => undefined),
  getConfigFileNames: alive(() => []),
  getConfigSourceFile: alive(() => undefined),
  getSourceFileByPath: getSourceFile,
})
