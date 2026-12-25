import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import satisfies from 'semver/functions/satisfies.js'
import type { UnstableAstModule } from '../ast/unstableAst'
import { createClassicBackend } from './classicBackend'
import type { ClassicTypeScript } from './classicTypeScript'
import { createNativeBackend, type NativeTypeScript } from './nativeBackend'
import { createUnstableBackend, type UnstableTypeScript } from './unstableBackend'

/**
 * How the bridge drives a TypeScript version:
 * `classic` translates to the `ts` namespace of 4.9 to 6.x,
 * `unstable` converts from the `typescript/unstable/*` API of 7.0,
 * `native` uses the `typescript/sync` API of 7.1 and later as it is.
 */
export type BackendKind = 'classic' | 'unstable' | 'native'

export type BackendInfo = {
  kind: BackendKind
  /** The module specifier the backend was loaded from, such as `typescript` or an alias. */
  specifier: string
  /** The `name` in the loaded package's package.json, which differs from `specifier` for aliases. */
  packageName: string
  version: string
}

/** Thrown when the installed TypeScript is outside the supported peer range `>=4.9 <8`. */
export class UnsupportedTypeScriptError extends Error {
  /** The detected version of the installed package. */
  readonly version: string
  /** The requested module specifier, such as `typescript` or an alias. */
  readonly specifier: string

  constructor(version: string, specifier: string) {
    super(`typescript-bridge supports TypeScript >=4.9 <8, but '${specifier}' is ${version}.`)
    this.name = 'UnsupportedTypeScriptError'
    this.version = version
    this.specifier = specifier
  }
}

// The peer range admits stable releases only, but a prerelease installed anyway (a beta,
// RC or nightly) still runs on the backend of its line. Without `includePrerelease`, semver
// would only match prereleases of the bounds themselves, such as 7.1.0-rc.
export const backendKindOf = (version: string): BackendKind | undefined => {
  const within = (range: string) => satisfies(version, range, { includePrerelease: true })
  if (within('>=4.9.0-0 <7.0.0-0')) return 'classic'
  if (within('>=7.0.0-0 <7.1.0-0')) return 'unstable'
  if (within('>=7.1.0-0 <8.0.0-0')) return 'native'
  return undefined
}

const requireFromBridge = createRequire(import.meta.url)

const readPackage = (specifier: string) => {
  const { name, version } = requireFromBridge(`${specifier}/package.json`) as {
    name: string
    version: string
  }
  return { name, version }
}

const isModuleNotFound = (error: unknown) =>
  (error as { code?: unknown }).code === 'MODULE_NOT_FOUND'

// TypeScript 7 ships its API as ES modules. Loading them synchronously needs
// require(esm), which Node.js has unflagged since 20.19 and 22.12.
// `primary` marks the entry that identifies the package. Only its absence means the package
// is not TypeScript; a missing secondary entry in a real TypeScript install is reported as such.
const requireEsm = (specifier: string, entry: string, version: string, primary: boolean) => {
  try {
    return requireFromBridge(entry)
  } catch (error) {
    if (isModuleNotFound(error) && (error as Error).message.includes(`'${entry}'`)) {
      throw new Error(
        primary
          ? `'${specifier}' is not a TypeScript package: it has no '${entry}' entry point.`
          : `TypeScript ${version} has no '${entry}' entry point, which the bridge needs.`,
        { cause: error },
      )
    }
    if ((error as { code?: unknown }).code === 'ERR_REQUIRE_ESM') {
      throw new Error(
        `TypeScript ${version} is an ES module API, which the synchronous bridge loads with require(esm). Use Node.js 20.19, 22.12 or later.`,
        { cause: error },
      )
    }
    throw error
  }
}

const readTypeScriptPackage = (specifier: string) => {
  try {
    return readPackage(specifier)
  } catch (error) {
    if (isModuleNotFound(error)) {
      throw new Error(
        `Cannot find the TypeScript package '${specifier}' from ${fileURLToPath(import.meta.url)}. Install typescript as a peer dependency (supported range >=4.9 <8), or pass the specifier of an installed TypeScript package.`,
        { cause: error },
      )
    }
    throw error
  }
}

/** Resolves `specifier` from where typescript-bridge is installed, as a peer dependency is resolved. */
export const loadBackend = (specifier: string, currentDirectory: string) => {
  const { name, version } = readTypeScriptPackage(specifier)
  const kind = backendKindOf(version)
  if (kind === undefined) throw new UnsupportedTypeScriptError(version, specifier)
  const info: BackendInfo = { kind, specifier, packageName: name, version }
  switch (kind) {
    case 'classic':
      return {
        info,
        ...createClassicBackend(
          requireFromBridge(specifier) as ClassicTypeScript,
          currentDirectory,
        ),
      }
    case 'unstable':
      return {
        info,
        ...createUnstableBackend(
          requireEsm(specifier, `${specifier}/unstable/sync`, version, true) as UnstableTypeScript,
          requireEsm(specifier, `${specifier}/unstable/ast`, version, false) as UnstableAstModule,
          currentDirectory,
          version,
        ),
      }
    case 'native':
      return {
        info,
        ...createNativeBackend(
          requireEsm(specifier, `${specifier}/sync`, version, true) as NativeTypeScript,
          currentDirectory,
          version,
        ),
      }
  }
}

const knownSpecifiers = ['typescript', '@typescript/typescript6', '@typescript/native-preview']

/**
 * Lists the TypeScript packages installed next to typescript-bridge that it can use,
 * including side-by-side installs such as `@typescript/typescript6` for the 6.0
 * classic API next to a TypeScript 7 `typescript`.
 *
 * @example
 * findTypeScriptInstallations()
 * // [{ kind: 'native', specifier: 'typescript', packageName: 'typescript', version: '7.1.2' },
 * //  { kind: 'classic', specifier: '@typescript/typescript6', packageName: '@typescript/typescript6', version: '6.0.2' }]
 */
export const findTypeScriptInstallations = (specifiers: readonly string[] = knownSpecifiers) =>
  specifiers.flatMap((specifier): BackendInfo[] => {
    try {
      const { name, version } = readPackage(specifier)
      const kind = backendKindOf(version)
      return kind === undefined ? [] : [{ kind, specifier, packageName: name, version }]
    } catch (error) {
      if ((error as { code?: unknown }).code === 'MODULE_NOT_FOUND') return []
      throw error
    }
  })
