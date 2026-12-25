import { resolve } from 'node:path'

// What TypeScript counts as relative. It rejects targets such as `src/*` without a `baseUrl`
// (TS5090), and making those absolute would hide the error.
const isRelative = (target: string) => /^\.\.?($|[\\/])/.test(target)

/**
 * Resolves the relative targets of a `paths` mapping against `base`, so the mapping
 * means the same wherever the tsconfig that carries it is placed.
 */
export const absolutizePaths = (
  paths: Readonly<Record<string, unknown>>,
  base: string | undefined,
) =>
  Object.fromEntries(
    Object.entries(paths).map(([pattern, targets]) => {
      // Like 7.1, keep the mapping but only take strings from a target list.
      const strings = Array.isArray(targets)
        ? targets.filter((target): target is string => typeof target === 'string')
        : []
      return [
        pattern,
        strings.map((target) =>
          base !== undefined && isRelative(target)
            ? resolve(base, target).split('\\').join('/')
            : target,
        ),
      ]
    }),
  )
