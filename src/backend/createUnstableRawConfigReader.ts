import { dirname, isAbsolute, relative, sep } from 'node:path'

type RawConfig = Record<string, unknown>

const inheritedPathLists = ['files', 'include', 'exclude'] as const

const relativeTo = (directory: string, path: unknown) =>
  typeof path !== 'string' || directory === '' || isAbsolute(path) || /^\$\{configDir\}/i.test(path)
    ? path
    : `${directory}/${path}`

/**
 * Reads the JSON of a tsconfig with what TypeScript copies into it from the configs it
 * extends: `files`, `include`, `exclude` and `compileOnSave`. TypeScript 7.0's API does not
 * return it. Which file an `extends` value names is left to `resolveExtended`.
 *
 * When configs extend each other in a circle, `circularity` lists them in order, ending with
 * the file that was reached twice.
 */
export const createUnstableRawConfigReader = (
  resolveExtended: (specifier: string, directory: string) => string | undefined,
  readConfig: (fileName: string) => RawConfig | undefined,
) => {
  type Result = { raw: RawConfig | undefined; circularity: readonly string[] | undefined }
  const read = (
    configFileName: string,
    extendedBy: readonly string[],
    finished: Map<string, Result>,
  ): Result => {
    const chain = [...extendedBy, configFileName]
    if (extendedBy.includes(configFileName)) return { raw: undefined, circularity: chain }
    // Configs that share their bases would otherwise have them read once per path that leads
    // there, which doubles with every level of `extends` lists.
    const known = finished.get(configFileName)
    if (known !== undefined) return known
    const result = readUnfinished(configFileName, chain, finished)
    finished.set(configFileName, result)
    return result
  }
  const readUnfinished = (
    configFileName: string,
    chain: readonly string[],
    finished: Map<string, Result>,
  ): Result => {
    const own = readConfig(configFileName)
    if (own === undefined) return { raw: undefined, circularity: undefined }
    const directory = dirname(configFileName)
    const bases = [own.extends].flat().flatMap((specifier) => {
      if (typeof specifier !== 'string') return []
      const baseFileName = resolveExtended(specifier, directory)
      if (baseFileName === undefined) return []
      const baseDirectory = relative(directory, dirname(baseFileName)).split(sep).join('/')
      const { raw = {}, circularity } = read(baseFileName, chain, finished)
      return [{ raw, circularity, baseDirectory }]
    })
    const merged = { ...own }
    // Later entries of `extends` win over earlier ones, and the config itself over all of them.
    for (const key of inheritedPathLists) {
      const base = bases.filter(({ raw }) => Array.isArray(raw[key])).at(-1)
      if (own[key] || base === undefined) continue
      merged[key] = (base.raw[key] as unknown[]).map((path) => relativeTo(base.baseDirectory, path))
    }
    const inheritedCompileOnSave = bases
      .map(({ raw }) => raw.compileOnSave)
      .filter((value) => value !== undefined)
      .at(-1)
    if (own.compileOnSave === undefined && inheritedCompileOnSave) {
      merged.compileOnSave = inheritedCompileOnSave
    }
    return {
      raw: merged,
      circularity: bases.find(({ circularity }) => circularity !== undefined)?.circularity,
    }
  }
  return (configFileName: string) => read(configFileName, [], new Map())
}
