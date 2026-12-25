import {
  isArrayLiteralExpression,
  isIdentifier,
  isNumericLiteral,
  isObjectLiteralExpression,
  isPrefixUnaryExpression,
  isPropertyAssignment,
  isStringLiteral,
  type Node,
} from './ast'
import { SyntaxKind } from './typescript71/enums/syntaxKind.js'

/**
 * The value of an expression in a JSON file, read as TypeScript 7.1 reads tsconfigs: names and
 * strings may be written as in JavaScript. For what is no JSON value, such as a call, it returns
 * `undefined`, which becomes `null` in an object and is left out of a list.
 */
export const jsonValueOf = (node: Node): unknown => {
  switch (node.kind) {
    case SyntaxKind.TrueKeyword:
      return true
    case SyntaxKind.FalseKeyword:
      return false
    case SyntaxKind.NullKeyword:
      return null
  }
  if (isStringLiteral(node)) return node.text
  if (isNumericLiteral(node)) return Number(node.text)
  if (isPrefixUnaryExpression(node)) {
    return node.operator === SyntaxKind.MinusToken && isNumericLiteral(node.operand)
      ? -Number(node.operand.text)
      : undefined
  }
  if (isArrayLiteralExpression(node)) {
    return node.elements.map(jsonValueOf).filter((value) => value !== undefined)
  }
  if (!isObjectLiteralExpression(node)) return undefined
  // Unlike assignments, `fromEntries` makes `__proto__` a property like any other.
  return Object.fromEntries(
    node.properties.flatMap((property) => {
      if (!isPropertyAssignment(property)) return []
      const { name, initializer } = property
      return isIdentifier(name) || isStringLiteral(name) || isNumericLiteral(name)
        ? [[name.text, jsonValueOf(initializer) ?? null]]
        : []
    }),
  )
}
