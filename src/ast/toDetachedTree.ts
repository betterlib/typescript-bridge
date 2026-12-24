import type { Node, NodeArray } from '../typescript71/dist/ast/ast'
import { getSynthesizedDeepClone } from '../typescript71/dist/ast/clone.js'
import { NodeFlags } from '../typescript71/enums/nodeFlags.js'

type Writable<T> = { -readonly [Key in keyof T]: T[Key] }

/**
 * Copies a tree that a checker built into nodes of TypeScript 7.1's own factory, which belong to no file.
 * The checkers before 7.0 leave the parents out and may put nodes of the program into the tree, so those have to stay as they are.
 */
export const toDetachedTree = <T extends Node>(tree: T): T => {
  const copy = getSynthesizedDeepClone(tree)
  const detach = (node: Node) => {
    Object.assign(node as Writable<Node>, { pos: -1, end: -1, flags: NodeFlags.Synthesized })
    node.forEachChild(detach, (nodes: NodeArray<Node>) => {
      Object.assign(nodes, { pos: -1, end: -1 })
      nodes.forEach(detach)
    })
  }
  detach(copy)
  return copy
}
