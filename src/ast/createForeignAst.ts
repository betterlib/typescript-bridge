import { childProperties } from '../typescript71/dist/api/node/protocol.generated.js'
import type {
  FileReference,
  Modifier,
  ModifierLike,
  Node,
  NodeArray,
  SourceFile,
} from '../typescript71/dist/ast/ast'
import * as astnav from '../typescript71/dist/ast/astnav.js'
import type { LanguageVariant } from '../typescript71/enums/languageVariant.js'
import { ModifierFlags } from '../typescript71/enums/modifierFlags.js'
import type { NodeFlags } from '../typescript71/enums/nodeFlags.js'
import type { ScriptKind } from '../typescript71/enums/scriptKind.js'
import { SyntaxKind } from '../typescript71/enums/syntaxKind.js'
import { toDetachedTree } from './toDetachedTree'

/** A syntax node of another TypeScript version: a classic `ts.Node` or a 7.0 remote node. */
export type ForeignNode = {
  readonly kind: number
  readonly pos: number
  readonly end: number
  readonly flags: number
  readonly parent?: ForeignNode | undefined
  readonly jsDoc?: readonly ForeignNode[] | undefined
}

type ForeignNodeArray = readonly ForeignNode[] & {
  readonly pos: number
  readonly end: number
  readonly hasTrailingComma?: boolean | undefined
}

/** Properties of TypeScript 7.1 nodes that hold data instead of child nodes. */
export type DataProperty =
  | 'text'
  | 'rawText'
  | 'operator'
  | 'token'
  | 'keyword'
  | 'keywordToken'
  | 'phaseModifier'
  | 'templateFlags'
  | 'tokenFlags'
  | 'isTypeOnly'
  | 'isTypeOf'
  | 'isExportEquals'
  | 'multiLine'
  | 'isArrayType'
  | 'isBracketed'
  | 'isNameFirst'
  | 'containsOnlyTriviaWhiteSpaces'

const dataProperties: readonly DataProperty[] = [
  'text',
  'rawText',
  'operator',
  'token',
  'keyword',
  'keywordToken',
  'phaseModifier',
  'templateFlags',
  'tokenFlags',
  'isTypeOnly',
  'isTypeOf',
  'isExportEquals',
  'multiLine',
  'isArrayType',
  'isBracketed',
  'isNameFirst',
  'containsOnlyTriviaWhiteSpaces',
]

/** What a backend tells the wrapper about its own nodes. */
export type ForeignAstAdapter = {
  kindOf: (node: ForeignNode) => SyntaxKind
  nodeFlagsOf: (node: ForeignNode) => NodeFlags
  /** Where the node starts in 7.1, which differs from the foreign `pos` for some nodes. */
  posOf: (node: ForeignNode) => number
  /**
   * The foreign value behind the 7.1 child property `property` of a node of `kind`: a
   * foreign node, a foreign node array, or `undefined`.
   */
  childOf: (node: ForeignNode, kind: SyntaxKind, property: string) => unknown
  /** The 7.1 value of a data property, or `undefined` when nodes of `kind` do not have it. */
  dataOf: (node: ForeignNode, kind: SyntaxKind, property: DataProperty) => unknown
  sourceFile: {
    fileName: (sourceFile: ForeignNode) => string
    path: (sourceFile: ForeignNode) => string
    text: (sourceFile: ForeignNode) => string
    languageVariant: (sourceFile: ForeignNode) => LanguageVariant
    scriptKind: (sourceFile: ForeignNode) => ScriptKind
    isDeclarationFile: (sourceFile: ForeignNode) => boolean
    fileReferences: (
      sourceFile: ForeignNode,
      list: 'referencedFiles' | 'typeReferenceDirectives' | 'libReferenceDirectives',
    ) => readonly FileReference[]
    /** Node lists and nodes the file records while parsing and binding, such as `imports`. */
    recorded: (sourceFile: ForeignNode, property: RecordedProperty) => unknown
    getLineStarts: (sourceFile: ForeignNode) => readonly number[]
  }
}

export type RecordedProperty =
  | 'imports'
  | 'moduleAugmentations'
  | 'ambientModuleNames'
  | 'externalModuleIndicator'
  | 'commonJsModuleIndicator'

const childPropertyNames = [...new Set(Object.values(childProperties).flat())].filter(
  (name): name is string => name !== undefined,
)

const modifierFlagOf = (kind: SyntaxKind) => {
  switch (kind) {
    case SyntaxKind.StaticKeyword:
      return ModifierFlags.Static
    case SyntaxKind.PublicKeyword:
      return ModifierFlags.Public
    case SyntaxKind.ProtectedKeyword:
      return ModifierFlags.Protected
    case SyntaxKind.PrivateKeyword:
      return ModifierFlags.Private
    case SyntaxKind.AbstractKeyword:
      return ModifierFlags.Abstract
    case SyntaxKind.AccessorKeyword:
      return ModifierFlags.Accessor
    case SyntaxKind.ExportKeyword:
      return ModifierFlags.Export
    case SyntaxKind.DeclareKeyword:
      return ModifierFlags.Ambient
    case SyntaxKind.ConstKeyword:
      return ModifierFlags.Const
    case SyntaxKind.DefaultKeyword:
      return ModifierFlags.Default
    case SyntaxKind.AsyncKeyword:
      return ModifierFlags.Async
    case SyntaxKind.ReadonlyKeyword:
      return ModifierFlags.Readonly
    case SyntaxKind.OverrideKeyword:
      return ModifierFlags.Override
    case SyntaxKind.InKeyword:
      return ModifierFlags.In
    case SyntaxKind.OutKeyword:
      return ModifierFlags.Out
    case SyntaxKind.Decorator:
      return ModifierFlags.Decorator
    default:
      return ModifierFlags.None
  }
}

const { getChildren, getFirstToken, getLastToken } = astnav
// Exported by 7.1's astnav module at runtime, but left out of its declarations.
const { getTokenPosOfNode } = astnav as unknown as {
  getTokenPosOfNode: (node: Node, sourceFile: SourceFile, includeJsDoc?: boolean) => number
}

const lineOfPosition = (lineStarts: readonly number[], position: number) => {
  let low = 0
  let high = lineStarts.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if ((lineStarts[middle] as number) <= position) low = middle
    else high = middle - 1
  }
  return low
}

const foreignKey = Symbol('foreign')
const rekindedKey = Symbol('rekinded')

type Wrapped = Node & { readonly [foreignKey]: ForeignNode; readonly [rekindedKey]: boolean }

// Where 7.1 presents a foreign node as another kind, the foreign property behind each
// child of the presented kind.
const rekindedProperty = (kind: SyntaxKind, property: string) => {
  switch (kind) {
    case SyntaxKind.TypeReference:
      return property === 'typeName' ? 'expression' : property
    case SyntaxKind.QualifiedName:
      return property === 'left' ? 'expression' : property === 'right' ? 'name' : property
    default:
      return property
  }
}

// Comments may sit between the last element and the comma. A comment can only match in one way:
// without the lookahead it could also run on to the end of a later one, and text without a comma, which
// a syntax error leaves here, would take time exponential in the number of comments.
const startsWithComma = /^(?:\s|\/\/[^\n]*\n|\/\*(?:(?!\*\/)[\s\S])*?\*\/)*,/

/**
 * Presents the syntax trees of TypeScript 4.9 to 7.0 with the shape and numbers of
 * TypeScript 7.1's AST: the same `SyntaxKind` values, property names and node methods.
 * Nodes are wrapped on first access, and the same foreign node always yields the same wrapper.
 */
export const createForeignAst = (adapter: ForeignAstAdapter) => {
  const wrappers = new WeakMap<ForeignNode, Wrapped>()
  const arrays = new WeakMap<ForeignNodeArray, NodeArray<Node>>()

  const foreignOf = (node: Node) => (node as Wrapped)[foreignKey]

  const foreignSourceFileText = (node: ForeignNode) => {
    let current: ForeignNode = node
    while (adapter.kindOf(current) !== SyntaxKind.SourceFile) {
      if (current.parent === undefined) return undefined
      current = current.parent
    }
    return adapter.sourceFile.text(current)
  }

  // TypeScript 7.0 does not send `hasTrailingComma`, so it is read from the source text.
  const hasTrailingComma = (array: ForeignNodeArray) => {
    if (array.hasTrailingComma !== undefined) return array.hasTrailingComma
    const last = array[array.length - 1]
    if (last === undefined) return false
    const text = foreignSourceFileText(last)
    return text !== undefined && startsWithComma.test(text.slice(last.end, array.end))
  }

  const wrapArray = (array: ForeignNodeArray): NodeArray<Node> => {
    const cached = arrays.get(array)
    if (cached !== undefined) return cached
    const wrapped = Object.assign(
      array.map((node) => wrap(node)),
      {
        pos: array.pos,
        end: array.end,
        hasTrailingComma: hasTrailingComma(array),
        transformFlags: 0,
      },
    )
    arrays.set(array, wrapped)
    return wrapped
  }

  const wrapValue = (value: unknown) => {
    if (value === undefined || value === null) return undefined
    if (Array.isArray(value)) return wrapArray(value as unknown as ForeignNodeArray)
    if (typeof value === 'object') return wrap(value as ForeignNode)
    return value
  }

  const childOf = (node: Wrapped, property: string) => {
    const kind = node.kind
    if (!childProperties[kind]?.includes(property)) return undefined
    const foreign = foreignOf(node)
    return wrapValue(
      node[rekindedKey]
        ? (foreign as unknown as Record<string, unknown>)[rekindedProperty(kind, property)]
        : adapter.childOf(foreign, kind, property),
    )
  }

  const childOrderOf = (node: Node) => {
    const properties = childProperties[node.kind] ?? []
    // Type-first JSDoc tags (`@param {string} a`) visit the type before the
    // name in source order, as TypeScript 7.1 does.
    if (
      (node.kind === SyntaxKind.JSDocParameterTag || node.kind === SyntaxKind.JSDocPropertyTag) &&
      adapter.dataOf(foreignOf(node as Wrapped), node.kind, 'isNameFirst') === false
    ) {
      return properties.map((property) =>
        property === 'name' ? 'typeExpression' : property === 'typeExpression' ? 'name' : property,
      )
    }
    return properties
  }

  const childValuesOf = (node: Node) =>
    childOrderOf(node).flatMap((property) => {
      const value = property === undefined ? undefined : childOf(node as Wrapped, property)
      return typeof value === 'object' ? [value as Node | NodeArray<Node>] : []
    })

  const sourceFileOf = (node: Node) => {
    let current: Node = node
    while (current.kind !== SyntaxKind.SourceFile) current = current.parent
    return current as SourceFile
  }

  const nodePrototype = {
    get parent() {
      return wrapValue(foreignOf(this as unknown as Node).parent)
    },
    get jsDoc() {
      const jsDoc = foreignOf(this as unknown as Node).jsDoc
      return jsDoc === undefined || jsDoc.length === 0 ? undefined : jsDoc.map((each) => wrap(each))
    },
    get modifierFlags() {
      const modifiers = (this as unknown as { modifiers?: NodeArray<ModifierLike> }).modifiers
      return (modifiers ?? []).reduce(
        (flags, modifier) => flags | modifierFlagOf(modifier.kind),
        ModifierFlags.None as number,
      )
    },
    forEachChild<T>(
      visitor: (node: Node) => T,
      visitArray?: (nodes: NodeArray<Node>) => T,
    ): T | undefined {
      for (const child of childValuesOf(this as unknown as Node)) {
        if (Array.isArray(child)) {
          const result = visitArray
            ? visitArray(child as NodeArray<Node>)
            : (child as NodeArray<Node>).reduce<T | undefined>(
                (found, each) => found || visitor(each),
                undefined,
              )
          if (result) return result
        } else if ((child as Node).kind !== SyntaxKind.JSDoc) {
          const result = visitor(child as Node)
          if (result) return result
        }
      }
      return undefined
    },
    *childrenIter<TNext = void>(): Generator<Node, TNext | undefined, TNext> {
      for (const child of childValuesOf(this as unknown as Node)) {
        for (const node of Array.isArray(child) ? (child as NodeArray<Node>) : [child as Node]) {
          if (node.kind === SyntaxKind.JSDoc) continue
          const result = yield node
          if (result) return result
        }
      }
      return undefined
    },
    getSourceFile() {
      return sourceFileOf(this as unknown as Node)
    },
    // Token positions and token children come from 7.1's own scanner-based helpers, which
    // only read the node shape, so they match 7.1 on every backend.
    getStart(sourceFile?: SourceFile, includeJsDocComment?: boolean) {
      const node = this as unknown as Node
      return getTokenPosOfNode(node, sourceFile ?? sourceFileOf(node), includeJsDocComment)
    },
    getFullStart() {
      return (this as unknown as Node).pos
    },
    getEnd() {
      return (this as unknown as Node).end
    },
    getWidth(sourceFile?: SourceFile) {
      return (this as unknown as Node).end - this.getStart(sourceFile)
    },
    getFullWidth() {
      const node = this as unknown as Node
      return node.end - node.pos
    },
    getLeadingTriviaWidth(sourceFile?: SourceFile) {
      return this.getStart(sourceFile) - (this as unknown as Node).pos
    },
    getFullText(sourceFile?: SourceFile) {
      const node = this as unknown as Node
      return (sourceFile ?? sourceFileOf(node)).text.substring(node.pos, node.end)
    },
    getText(sourceFile?: SourceFile) {
      const node = this as unknown as Node
      const file = sourceFile ?? sourceFileOf(node)
      return file.text.substring(this.getStart(file), node.end)
    },
    getChildCount(sourceFile?: SourceFile) {
      return this.getChildren(sourceFile).length
    },
    getChildAt(index: number, sourceFile?: SourceFile) {
      return this.getChildren(sourceFile)[index] as Node
    },
    getChildren(sourceFile?: SourceFile): readonly Node[] {
      return getChildren(this as unknown as Node, sourceFile)
    },
    getFirstToken(sourceFile?: SourceFile) {
      return getFirstToken(this as unknown as Node, sourceFile)
    },
    getLastToken(sourceFile?: SourceFile) {
      return getLastToken(this as unknown as Node, sourceFile)
    },
    getModifiers() {
      const modifiers = (this as unknown as { modifiers?: NodeArray<ModifierLike> }).modifiers
      const withoutDecorators = modifiers?.filter(
        (modifier): modifier is Modifier => modifier.kind !== SyntaxKind.Decorator,
      )
      return withoutDecorators?.length ? withoutDecorators : undefined
    },
  }
  for (const property of childPropertyNames) {
    Object.defineProperty(nodePrototype, property, {
      get(this: Wrapped) {
        return childOf(this, property)
      },
      enumerable: true,
    })
  }
  for (const property of dataProperties) {
    Object.defineProperty(nodePrototype, property, {
      get(this: Wrapped) {
        return adapter.dataOf(foreignOf(this), this.kind, property)
      },
      enumerable: true,
    })
  }

  const file = adapter.sourceFile
  const sourceFileGetter = <T>(read: (node: ForeignNode) => T) =>
    function (this: Wrapped) {
      return read(foreignOf(this))
    }
  const recorded = (property: RecordedProperty) =>
    function (this: Wrapped) {
      return wrapValue(file.recorded(foreignOf(this), property))
    }
  const sourceFilePrototype = Object.create(nodePrototype, {
    fileName: { get: sourceFileGetter((node) => file.fileName(node)), enumerable: true },
    path: { get: sourceFileGetter((node) => file.path(node)), enumerable: true },
    text: { get: sourceFileGetter((node) => file.text(node)), enumerable: true },
    originalText: { get: sourceFileGetter((node) => file.text(node)), enumerable: true },
    languageVariant: {
      get: sourceFileGetter((node) => file.languageVariant(node)),
      enumerable: true,
    },
    scriptKind: { get: sourceFileGetter((node) => file.scriptKind(node)), enumerable: true },
    isDeclarationFile: {
      get: sourceFileGetter((node) => file.isDeclarationFile(node)),
      enumerable: true,
    },
    referencedFiles: {
      get: sourceFileGetter((node) => file.fileReferences(node, 'referencedFiles')),
      enumerable: true,
    },
    typeReferenceDirectives: {
      get: sourceFileGetter((node) => file.fileReferences(node, 'typeReferenceDirectives')),
      enumerable: true,
    },
    libReferenceDirectives: {
      get: sourceFileGetter((node) => file.fileReferences(node, 'libReferenceDirectives')),
      enumerable: true,
    },
    imports: { get: recorded('imports'), enumerable: true },
    moduleAugmentations: { get: recorded('moduleAugmentations'), enumerable: true },
    ambientModuleNames: {
      get: sourceFileGetter((node) => file.recorded(node, 'ambientModuleNames')),
      enumerable: true,
    },
    externalModuleIndicator: { get: recorded('externalModuleIndicator'), enumerable: true },
    commonJsModuleIndicator: { get: recorded('commonJsModuleIndicator'), enumerable: true },
    spanMap: { value: undefined, enumerable: true },
    getLineStarts: {
      value(this: Wrapped) {
        return file.getLineStarts(foreignOf(this))
      },
    },
    // Computed as 7.1 does, which neither clamps nor checks the character.
    getLineAndCharacterOfPosition: {
      value(this: Wrapped, position: number) {
        const lineStarts = file.getLineStarts(foreignOf(this))
        const line = lineOfPosition(lineStarts, position)
        return { line, character: position - (lineStarts[line] as number) }
      },
    },
    getPositionOfLineAndCharacter: {
      value(this: Wrapped, line: number, character: number) {
        const lineStarts = file.getLineStarts(foreignOf(this))
        if (line < 0 || line >= lineStarts.length)
          throw new Error(`Bad line number. Line: ${line}, lineStarts.length: ${lineStarts.length}`)
        return (lineStarts[line] as number) + character
      },
    },
  })

  // 7.1 parses `implements` clauses and interface `extends` clauses as type references,
  // where older versions keep the expression `a.b<T>` of class `extends` clauses.
  const isTypeHeritageElement = (foreign: ForeignNode) => {
    const clause = foreign.parent
    if (clause === undefined || adapter.kindOf(clause) !== SyntaxKind.HeritageClause) return false
    if (adapter.dataOf(clause, SyntaxKind.HeritageClause, 'token') === SyntaxKind.ImplementsKeyword)
      return true
    return (
      clause.parent !== undefined &&
      adapter.kindOf(clause.parent) === SyntaxKind.InterfaceDeclaration
    )
  }

  // 7.1 also holds the class of `@implements` and `@extends` tags as a type reference,
  // where older versions keep an expression with type arguments.
  const isJSDocClassName = (foreign: ForeignNode) => {
    const parent = foreign.parent
    if (parent === undefined) return false
    const parentKind = adapter.kindOf(parent)
    return (
      parentKind === SyntaxKind.JSDocImplementsTag || parentKind === SyntaxKind.JSDocAugmentsTag
    )
  }

  const presentedKindOf = (foreign: ForeignNode, kind: SyntaxKind) => {
    if (
      kind === SyntaxKind.ExpressionWithTypeArguments &&
      (isTypeHeritageElement(foreign) || isJSDocClassName(foreign))
    )
      return SyntaxKind.TypeReference
    const parent = foreign.parent
    if (
      kind === SyntaxKind.PropertyAccessExpression &&
      parent !== undefined &&
      (parent as unknown as { expression?: unknown }).expression === foreign
    ) {
      const parentWrapper = wrap(parent)
      if (
        parentWrapper[rekindedKey] &&
        (parentWrapper.kind === SyntaxKind.TypeReference ||
          parentWrapper.kind === SyntaxKind.QualifiedName)
      )
        return SyntaxKind.QualifiedName
    }
    return kind
  }

  const wrap = (foreign: ForeignNode): Wrapped => {
    const cached = wrappers.get(foreign)
    if (cached !== undefined) return cached
    const foreignKind = adapter.kindOf(foreign)
    const kind = presentedKindOf(foreign, foreignKind)
    const wrapped: Wrapped = Object.assign(
      Object.create(kind === SyntaxKind.SourceFile ? sourceFilePrototype : nodePrototype),
      {
        [foreignKey]: foreign,
        [rekindedKey]: kind !== foreignKind,
        kind,
        pos: adapter.posOf(foreign),
        end: foreign.end,
        flags: adapter.nodeFlagsOf(foreign),
      },
    )
    wrappers.set(foreign, wrapped)
    return wrapped
  }

  return {
    wrap: (foreign: ForeignNode): Node => wrap(foreign),
    /** Presents a tree that the installed checker built, which belongs to no file. */
    wrapBuilt: (foreign: ForeignNode): Node => toDetachedTree(wrap(foreign)),
    wrapSourceFile: (foreign: ForeignNode) => wrap(foreign) as unknown as SourceFile,
    /** The foreign node behind a node this wrapper produced, for passing nodes back to the backend. */
    unwrap: (node: Node) => {
      const foreign = foreignOf(node)
      if (foreign === undefined) throw new TypeError('The node does not come from this program.')
      return foreign
    },
  }
}

export type ForeignAst = ReturnType<typeof createForeignAst>
