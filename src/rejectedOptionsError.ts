import type { Diagnostic } from './diagnostic'

// Compiler option '{0}' requires a value of type {1}.
export const wrongOptionType = 5024

export const rejectedOptionsError = (version: string, errors: readonly Diagnostic[]) =>
  new TypeError(
    `TypeScript ${version} rejected compiler options: ${errors.map(({ text }) => text).join(' ')}`,
  )
