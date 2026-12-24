import type { Checker, Symbol as CheckerSymbol } from '../checker'
import { SymbolFlags } from '../typescript71/enums/symbolFlags.js'

const otherGenerics = SymbolFlags.Class | SymbolFlags.Interface | SymbolFlags.TypeAlias

/** The type parameters of a declared function, those of its first overload, and `undefined` for any other symbol. */
export const functionTypeParametersOf = (
  symbol: CheckerSymbol,
  checker: Pick<Checker, 'getSignatureFromDeclaration'>,
) => {
  const isFunction =
    (symbol.flags & SymbolFlags.Function) !== 0 && (symbol.flags & otherGenerics) === 0
  const declaration = isFunction ? symbol.declarations[0]?.resolve() : undefined
  return (
    declaration &&
    checker
      .getSignatureFromDeclaration(declaration)
      .getTypeParameters()
      .filter((parameter) => parameter.isTypeParameter())
  )
}
