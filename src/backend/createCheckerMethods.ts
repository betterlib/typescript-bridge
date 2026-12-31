import type { Checker } from '../checker'
import {
  type ArgumentKind,
  checkerMethodKinds,
  checkerMethods,
  type ObjectKind,
  type ResultKind,
} from '../checkerMethodKinds'
import type { NodeBuilderFlags } from '../typescript71/enums/nodeBuilderFlags.js'
import type { MethodLookup } from './createMethodLookup'

type Convert = (value: never) => unknown

export type CheckerConversions = {
  /** From the bridge's arguments to the installed checker's. */
  toForeign: Readonly<Record<Exclude<ArgumentKind, 'value'>, Convert>>
  /** From the installed checker's results to the bridge's. */
  fromForeign: Readonly<
    Record<Exclude<ObjectKind, 'node'>, Convert> & {
      node: (value: never, flags?: NodeBuilderFlags) => unknown
    }
  >
}

type AnyConvert = (value: unknown) => unknown
type ResultConvert = (value: unknown, flags?: NodeBuilderFlags) => unknown

const unchanged: AnyConvert = (value) => value

const unlessUndefined =
  (convert: AnyConvert): AnyConvert =>
  (value) =>
    value === undefined ? undefined : convert(value)

/**
 * Builds the checker methods that only forward to the installed checker's method of the same
 * name, converting arguments and results by their kinds in `checkerMethodKinds`. The methods
 * that need more than that are in `handwritten`.
 */
export const createCheckerMethods = (
  lookup: MethodLookup,
  { toForeign, fromForeign }: CheckerConversions,
  handwritten: Partial<Checker>,
): Checker => {
  const argumentConverter = (kind: ArgumentKind): AnyConvert => {
    switch (kind) {
      case 'value':
        return unchanged
      case 'symbol':
      case 'type':
      case 'signature':
        return toForeign[kind] as AnyConvert
      // Nodes and flags can be left out.
      default:
        return unlessUndefined(toForeign[kind] as AnyConvert)
    }
  }
  const resultConverter = (kind: ResultKind): ResultConvert => {
    if (kind === 'value') return unchanged
    const convertItem = fromForeign[kind.replace(/(\[\])?\??$/, '') as ObjectKind] as ResultConvert
    const convert: ResultConvert = kind.includes('[]')
      ? (list, flags) => (list as readonly unknown[]).map((item) => convertItem(item, flags))
      : convertItem
    return kind.endsWith('?')
      ? (value, flags) => (value === undefined ? undefined : convert(value, flags))
      : convert
  }
  const forwarded = Object.fromEntries(
    checkerMethods.map((method) => {
      const { args, result } = checkerMethodKinds[method]
      const converters = args.map(argumentConverter)
      const convertResult = resultConverter(result)
      const builderFlagsIndex = (args as readonly ArgumentKind[]).indexOf('nodeBuilderFlags')
      return [
        method,
        (...given: unknown[]) => {
          const call = lookup(method)
          return convertResult(
            call(...converters.map((convert, index) => convert(given[index]))),
            given[builderFlagsIndex] as NodeBuilderFlags | undefined,
          )
        },
      ]
    }),
  )
  return { ...(forwarded as Checker), ...handwritten }
}
