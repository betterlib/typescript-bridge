import type { CompilerOptions } from './compilerOptions'
import { type ConfigJson, toConfigJson } from './configJson'
import { latestDefaults, latestModuleFor } from './latestDefaults'

/**
 * Which defaults apply to options a caller leaves unset.
 * `native` keeps the installed TypeScript's own defaults; `latest` fills in TypeScript 7.1's.
 */
export type DefaultsMode = 'native' | 'latest'

const fromConfigFile = Symbol.for('typescript-bridge.fromConfigFile')

/**
 * Marks options as coming from a tsconfig file. The marker is an enumerable symbol
 * property, so it survives `{ ...options, outDir }` and keeps such a copy on native
 * defaults, while JSON serialization and `Object.entries` ignore it.
 */
export const markFromConfigFile = (options: CompilerOptions): CompilerOptions =>
  Object.assign({}, options, { [fromConfigFile]: true })

/**
 * `structuredClone` and JSON lose the marker but keep `configFilePath`, which TypeScript sets on
 * the options of a tsconfig, so either one tells where the options came from.
 */
export const isFromConfigFile = (options: CompilerOptions) =>
  fromConfigFile in options || Boolean(options.configFilePath)

// With these modules every TypeScript version derives the resolution from the module
// (node16 → node16, amd → classic, ...), so the 7.1 default must not override it.
const modulesWithDerivedResolution = [
  'node16',
  'node18',
  'node20',
  'nodenext',
  'amd',
  'umd',
  'system',
  'none',
]

const latestDefaultsFor = (options: CompilerOptions, json: ConfigJson): CompilerOptions =>
  Object.fromEntries(
    Object.entries({
      ...latestDefaults,
      ...(options.target === undefined ? {} : { module: latestModuleFor(options.target) }),
    }).filter(
      ([option]) =>
        !(option in json) &&
        !(
          option === 'moduleResolution' &&
          modulesWithDerivedResolution.includes(String(json.module))
        ),
    ),
  )

/**
 * Converts options to tsconfig spelling and, when the `latest` defaults apply, fills
 * in TypeScript 7.1's defaults for the options left unset. `defaultsMode` overrides the
 * automatic choice: options from `parseConfigFile` keep native defaults, all others get latest ones.
 * The filled-in options are also returned on their own, as `defaults`.
 */
export const prepareConfigJson = (
  options: CompilerOptions,
  defaultsMode: DefaultsMode | undefined,
) => {
  const { configFilePath: _origin, ...writtenOptions } = options
  const json = toConfigJson(writtenOptions)
  const mode = defaultsMode ?? (isFromConfigFile(options) ? 'native' : 'latest')
  const defaults = mode === 'native' ? {} : latestDefaultsFor(options, json)
  return {
    json: { ...toConfigJson(defaults), ...json },
    defaults,
    defaultKeys: new Set(Object.keys(defaults)),
  }
}
