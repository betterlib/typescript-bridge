import type { CompilerOptions } from './compilerOptions'
import type {
  JsxEmit,
  ModuleDetectionKind,
  ModuleKind,
  ModuleResolutionKind,
  NewLineKind,
  ScriptTarget,
} from './enums'
import { unreachable } from './unreachable'

/**
 * Compiler options as they are spelled in a tsconfig file: enum values are names.
 * Every backend understands this form, so it is the hand-off format between the
 * 7.1-shaped public options and backends whose enum numbers differ.
 */
export type ConfigJson = Record<string, unknown>

export const enumOptionNames = [
  'target',
  'module',
  'moduleResolution',
  'jsx',
  'newLine',
  'moduleDetection',
] as const
export type EnumOptionName = (typeof enumOptionNames)[number]

const invalidValue = (option: string, value: unknown, hint = '') => {
  const shown = typeof value === 'string' ? `'${value}'` : String(value)
  return new TypeError(`Invalid value for compiler option '${option}': ${shown}.${hint}`)
}

// `value` is `never`, so that an enum member without a name is a type error.
const invalidEnumValue = (option: EnumOptionName, enumName: string, value: never): never => {
  throw invalidValue(
    option,
    value,
    typeof value === 'string' ? ` Use the ${enumName} enum.` : undefined,
  )
}

const targetName = (value: ScriptTarget) => {
  switch (value) {
    case 0:
      return 'es3'
    case 1:
      return 'es5'
    case 2:
      return 'es2015'
    case 3:
      return 'es2016'
    case 4:
      return 'es2017'
    case 5:
      return 'es2018'
    case 6:
      return 'es2019'
    case 7:
      return 'es2020'
    case 8:
      return 'es2021'
    case 9:
      return 'es2022'
    case 10:
      return 'es2023'
    case 11:
      return 'es2024'
    case 12:
      return 'es2025'
    case 13:
      return 'es2026'
    case 99:
      return 'esnext'
    case 100:
      throw new Error('ScriptTarget.JSON is not a valid compiler option value.')
    default:
      return invalidEnumValue('target', 'ScriptTarget', value)
  }
}

const moduleName = (value: ModuleKind) => {
  switch (value) {
    case 0:
      return 'none'
    case 1:
      return 'commonjs'
    case 2:
      return 'amd'
    case 3:
      return 'umd'
    case 4:
      return 'system'
    case 5:
      return 'es2015'
    case 6:
      return 'es2020'
    case 7:
      return 'es2022'
    case 99:
      return 'esnext'
    case 100:
      return 'node16'
    case 101:
      return 'node18'
    case 102:
      return 'node20'
    case 199:
      return 'nodenext'
    case 200:
      return 'preserve'
    default:
      return invalidEnumValue('module', 'ModuleKind', value)
  }
}

const moduleResolutionName = (value: ModuleResolutionKind) => {
  switch (value) {
    case 0:
      return undefined
    case 1:
      return 'classic'
    case 2:
      return 'node10'
    case 3:
      return 'node16'
    case 99:
      return 'nodenext'
    case 100:
      return 'bundler'
    default:
      return invalidEnumValue('moduleResolution', 'ModuleResolutionKind', value)
  }
}

const jsxName = (value: JsxEmit) => {
  switch (value) {
    case 0:
      return undefined
    case 1:
      return 'preserve'
    case 2:
      return 'react'
    case 3:
      return 'react-native'
    case 4:
      return 'react-jsx'
    case 5:
      return 'react-jsxdev'
    default:
      return invalidEnumValue('jsx', 'JsxEmit', value)
  }
}

const newLineName = (value: NewLineKind) => {
  switch (value) {
    case 0:
      return undefined
    case 1:
      return 'crlf'
    case 2:
      return 'lf'
    default:
      return invalidEnumValue('newLine', 'NewLineKind', value)
  }
}

const moduleDetectionName = (value: ModuleDetectionKind) => {
  switch (value) {
    case 0:
      return undefined
    case 1:
      return 'auto'
    case 2:
      return 'legacy'
    case 3:
      return 'force'
    default:
      return invalidEnumValue('moduleDetection', 'ModuleDetectionKind', value)
  }
}

const enumValueName = (option: EnumOptionName, options: CompilerOptions) => {
  switch (option) {
    case 'target':
      return options.target === undefined ? undefined : targetName(options.target)
    case 'module':
      return options.module === undefined ? undefined : moduleName(options.module)
    case 'moduleResolution':
      return options.moduleResolution === undefined
        ? undefined
        : moduleResolutionName(options.moduleResolution)
    case 'jsx':
      return options.jsx === undefined ? undefined : jsxName(options.jsx)
    case 'newLine':
      return options.newLine === undefined ? undefined : newLineName(options.newLine)
    case 'moduleDetection':
      return options.moduleDetection === undefined
        ? undefined
        : moduleDetectionName(options.moduleDetection)
    default:
      return unreachable(option)
  }
}

const isEnumOptionName = (option: string): option is EnumOptionName =>
  (enumOptionNames as readonly string[]).includes(option)

// TypeScript parses the tsconfig value `es2022` to the file name `lib.es2022.d.ts`, so
// options from parseConfigFile hold file names, which a tsconfig does not accept.
const libName = (lib: string) => {
  const name = lib.toLowerCase()
  return /^lib\.(.+)\.d\.ts$/.exec(name)?.[1] ?? name
}

const libNames = (value: unknown) => {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw invalidValue('lib', value, ' Use an array of names.')
  return value.map((lib: unknown) => {
    if (typeof lib !== 'string') throw invalidValue('lib', lib, ' Use names in the array.')
    return libName(lib)
  })
}

const configValue = (option: string, value: unknown, options: CompilerOptions) => {
  if (isEnumOptionName(option)) return enumValueName(option, options)
  return option === 'lib' ? libNames(value) : value
}

/**
 * Rewrites 7.1-shaped options into tsconfig spelling.
 * Options left `undefined` and enum members meaning "unset" (such as `JsxEmit.None`) are omitted.
 */
export const toConfigJson = (options: CompilerOptions) =>
  Object.fromEntries(
    Object.entries(options)
      .map(([option, value]) => [option, configValue(option, value, options)])
      .filter(([, value]) => value !== undefined),
  ) as ConfigJson
