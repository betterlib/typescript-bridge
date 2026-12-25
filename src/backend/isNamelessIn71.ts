import {
  isFunctionLike,
  isJSDocNodeKind,
  isJSDocParameterTag,
  isJSDocTemplateTag,
  isTypeParameterDeclaration,
  type JSDocTag,
  type Node,
} from '../typescript71/dist/ast/index.js'

/**
 * Whether TypeScript before 7 has a symbol for a name in JSDoc but 7.1 has none.
 *
 * These are the `param` of `@param name`, the name after it when the JSDoc belongs to something that only holds the function, such as a variable, and the name of a `@template`.
 */
export const isNamelessIn71 = (node: Node) => {
  const { parent } = node
  if (parent === undefined) return false
  if (isJSDocNodeKind(parent.kind) && (parent as JSDocTag).tagName === node) return true
  if (isTypeParameterDeclaration(parent)) return isJSDocTemplateTag(parent.parent)
  return (
    isJSDocParameterTag(parent) && node === parent.name && !isFunctionLike(parent.parent.parent)
  )
}
