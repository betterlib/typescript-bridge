import { childProperties } from '../typescript71/dist/api/node/protocol.generated.js'
import type { FileReference } from '../typescript71/dist/ast/ast'
import { LanguageVariant } from '../typescript71/enums/languageVariant.js'
import { NodeFlags } from '../typescript71/enums/nodeFlags.js'
import { ScriptKind } from '../typescript71/enums/scriptKind.js'
import { SyntaxKind } from '../typescript71/enums/syntaxKind.js'
import { TokenFlags } from '../typescript71/enums/tokenFlags.js'
import {
  createForeignAst,
  type DataProperty,
  type ForeignAstAdapter,
  type ForeignNode,
} from './createForeignAst'
import { createEnumTranslator, createFlagTranslator } from './enumTranslator'

type EnumObject = Readonly<Record<string, string | number>>

/** The members of the `typescript` module (4.9 to 6.x) that presenting its AST needs. */
export type ClassicAstTypeScript = {
  SyntaxKind: EnumObject
  NodeFlags: EnumObject
  TokenFlags?: EnumObject
  LanguageVariant: EnumObject
  ScriptKind: EnumObject
  ModuleKind: EnumObject
  idText: (identifier: never) => string
  forEachChild: (node: never, visit: (child: never) => void) => void
  containsParseError: (node: never) => boolean
  getLineStarts: (sourceFile: never) => readonly number[]
}

type ClassicNode = ForeignNode & Readonly<Record<string, unknown>>

const syntaxKindRenames = {
  EndOfFileToken: 'EndOfFile',
  AssertClause: 'ImportAttributes',
  AssertEntry: 'ImportAttribute',
  JSDocComment: 'JSDoc',
  JSDocTag: 'JSDocUnknownTag',
}

/**
 * Presents a classic TypeScript's syntax trees with TypeScript 7.1's AST shape.
 * Parent pointers missing before binding are filled in by `prepareSourceFile`.
 */
export const createClassicAst = (ts: ClassicAstTypeScript) => {
  const syntaxKindOf = createEnumTranslator(
    ts.SyntaxKind,
    SyntaxKind as unknown as EnumObject,
    SyntaxKind.Unknown,
    syntaxKindRenames,
  )
  // 7.1 marks nested namespaces with a synthesized `export` modifier instead of a flag.
  const nodeFlagsOf = createFlagTranslator(ts.NodeFlags, NodeFlags as unknown as EnumObject, {
    NestedNamespace: '',
  }) as (flags: number) => NodeFlags
  const flagsOf = (node: ForeignNode) => {
    const flags = nodeFlagsOf(node.flags) | (node.jsDoc?.length ? NodeFlags.HasJSDoc : 0)
    // Only the classic binder looks for the implicit return of a static block.
    return syntaxKindOf(node.kind) === SyntaxKind.ClassStaticBlockDeclaration
      ? flags & ~NodeFlags.HasImplicitReturn
      : flags
  }
  const tokenFlagsOf = ts.TokenFlags
    ? createFlagTranslator(ts.TokenFlags, TokenFlags as unknown as EnumObject)
    : () => 0
  const languageVariantOf = createEnumTranslator(
    ts.LanguageVariant,
    LanguageVariant as unknown as EnumObject,
    LanguageVariant.Standard,
  )
  const scriptKindOf = createEnumTranslator(
    ts.ScriptKind,
    ScriptKind as unknown as EnumObject,
    ScriptKind.Unknown,
  )
  const namespaceFlag = ts.NodeFlags.Namespace as number
  const nestedNamespaceFlag = ts.NodeFlags.NestedNamespace as number

  // Nodes the bridge adds where 7.1 has a node and classic TypeScript has none. They
  // carry 7.1 kinds and flags directly.
  const synthesizedKinds = new WeakMap<ForeignNode, SyntaxKind>()
  const synthesizedFlags = new WeakMap<ForeignNode, NodeFlags>()
  const synthesize = (
    kind: SyntaxKind,
    range: { pos: number; end: number },
    parent: ForeignNode,
    fields: Record<string, unknown> = {},
    flags: NodeFlags = NodeFlags.None,
  ) => {
    const node: ForeignNode = {
      kind: -1,
      pos: range.pos,
      end: range.end,
      flags: 0,
      parent,
      ...fields,
    }
    synthesizedKinds.set(node, kind)
    synthesizedFlags.set(node, flags)
    return node
  }
  const synthesizeText = (
    range: { pos: number; end: number },
    parent: ForeignNode,
    text: unknown,
  ) =>
    synthesize(
      SyntaxKind.JSDocText,
      range,
      parent,
      { text },
      nodeFlagsOf(parent.flags) & (NodeFlags.JSDoc | NodeFlags.JavaScriptFile),
    )
  const synthesizedArray = (nodes: readonly ForeignNode[], pos: number, end: number) =>
    Object.assign([...nodes], { pos, end })

  const synthesizedChildren = new WeakMap<ForeignNode, Map<string, unknown>>()
  const synthesizedChild = (node: ForeignNode, property: string, create: () => unknown) => {
    const children = synthesizedChildren.get(node) ?? new Map<string, unknown>()
    synthesizedChildren.set(node, children)
    if (!children.has(property)) children.set(property, create())
    return children.get(property)
  }

  // 7.1 gives each namespace after a dot, `B` in `namespace A.B {}`, a zero-width
  // `export` modifier where its name starts.
  const nestedNamespaceModifiers = (node: ClassicNode) =>
    synthesizedChild(node, 'modifiers', () => {
      const range = { pos: node.pos, end: node.pos }
      return synthesizedArray(
        [synthesize(SyntaxKind.ExportKeyword, range, node, {}, NodeFlags.Reparsed)],
        node.pos,
        node.pos,
      )
    })

  const textOf = (node: ForeignNode) => {
    let sourceFile: ForeignNode = node
    while (sourceFile.parent !== undefined) sourceFile = sourceFile.parent
    return (sourceFile as ClassicNode).text as string
  }

  // Classic parsers keep plain JSDoc comments as strings. 7.1 keeps them as `JSDocText`
  // nodes, and always gives a JSDoc comment a list, empty when there is no text.
  const jsDocComment = (node: ClassicNode) =>
    synthesizedChild(node, 'comment', () => {
      if (typeof node.comment === 'object') return node.comment
      const tags = node.tags as readonly ForeignNode[] | undefined
      const range = { pos: node.pos, end: tags?.[0]?.pos ?? node.end - 2 }
      const text = node.comment as string | undefined
      return synthesizedArray(text ? [synthesizeText(range, node, text)] : [], range.pos, range.end)
    })

  const skipCharacters = (text: string, start: number, characters: string) => {
    let pos = start
    while (pos < text.length && characters.includes(text.charAt(pos))) pos += 1
    return pos
  }

  // 7.1 starts a tag comment after the spaces that follow the tag, except for `@see`, where it
  // starts right after the referenced name, and for tags with a class, where it starts right
  // after the class or the brace that closes it.
  const tagCommentPos = (node: ClassicNode, kind: SyntaxKind, lastChildEnd: number) => {
    const text = textOf(node)
    switch (kind) {
      case SyntaxKind.JSDocSeeTag:
        return lastChildEnd
      case SyntaxKind.JSDocImplementsTag:
      case SyntaxKind.JSDocAugmentsTag: {
        const tagName = node.tagName as ForeignNode
        const className = node.class as ForeignNode
        if (!text.slice(tagName.end, className.pos).includes('{')) return lastChildEnd
        const pos = skipCharacters(text, lastChildEnd, ' \t\r\n')
        return text[pos] === '}' ? pos + 1 : pos
      }
      default:
        return skipCharacters(text, lastChildEnd, ' \t')
    }
  }

  const jsDocTagComment = (node: ClassicNode, kind: SyntaxKind) =>
    synthesizedChild(node, 'comment', () => {
      if (typeof node.comment !== 'string') return node.comment
      const lastChildEnd = Math.max(
        ...(childProperties[kind] ?? []).map((property) => {
          const child =
            property === 'comment' || property === undefined
              ? undefined
              : ownChildOf(node, kind, property)
          return typeof child === 'object' && child !== null ? (child as ForeignNode).end : -1
        }),
      )
      const range = { pos: tagCommentPos(node, kind, lastChildEnd), end: node.end }
      return synthesizedArray([synthesizeText(range, node, node.comment)], range.pos, range.end)
    })

  // TypeScript 4.9 parses `<a:b>` as one identifier named `a:b`, which later versions
  // and 7.1 split into a namespaced name.
  const hasJsxNamespacedName = ts.SyntaxKind.JsxNamespacedName !== undefined
  const jsxName = (node: ClassicNode, property: string) => {
    const name = node[property] as ClassicNode | undefined
    if (
      hasJsxNamespacedName ||
      name === undefined ||
      syntaxKindOf(name.kind) !== SyntaxKind.Identifier
    )
      return name
    const text = ts.idText(name as never)
    const colon = text.indexOf(':')
    if (colon === -1) return name
    return synthesizedChild(node, property, () => {
      const start = name.end - text.length
      const namespacedName = synthesize(SyntaxKind.JsxNamespacedName, name, node)
      Object.assign(namespacedName, {
        namespace: synthesize(
          SyntaxKind.Identifier,
          { pos: name.pos, end: start + colon },
          namespacedName,
          { text: text.slice(0, colon) },
        ),
        name: synthesize(
          SyntaxKind.Identifier,
          { pos: start + colon + 1, end: name.end },
          namespacedName,
          { text: text.slice(colon + 1) },
        ),
      })
      return namespacedName
    })
  }

  // 7.1 starts a node's first JSDoc comment where the node starts, and each later one
  // where the previous one ends, so the comments cover the node's leading trivia.
  // It starts the type literal of a `@typedef` at its first tag, not after the name of the typedef.
  const posOf = (node: ForeignNode) => {
    const kind = syntaxKindOf(node.kind)
    if (kind === SyntaxKind.JSDocTypeLiteral) {
      const tags = (node as ClassicNode).jsDocPropertyTags as readonly ForeignNode[] | undefined
      return tags?.[0]?.pos ?? node.pos
    }
    if (kind !== SyntaxKind.JSDoc || node.parent === undefined) return node.pos
    const siblings = (node.parent as ClassicNode).jsDoc as readonly ForeignNode[] | undefined
    const index = siblings?.indexOf(node) ?? -1
    if (index === -1) return node.pos
    return index === 0 ? node.parent.pos : (siblings?.[index - 1]?.end ?? node.pos)
  }

  // To build `(A | B)[]`, classic factories put the parentheses into the tree, where 7.1 leaves them to the printer.
  // Those copied from a declaration stay, and only they lead back to a node with a position.
  const isAddedParentheses = (value: unknown): value is ClassicNode => {
    let node = value as ClassicNode
    if (syntaxKindOf(node.kind) !== SyntaxKind.ParenthesizedType) return false
    while (node.original !== undefined) node = node.original as ClassicNode
    return node.pos < 0
  }
  const withoutAddedParentheses = (value: unknown): unknown => {
    if (typeof value !== 'object' || value === null) return value
    if (Array.isArray(value)) {
      const { pos, end } = value as unknown as ForeignNode
      return synthesizedArray(value.map(withoutAddedParentheses) as ForeignNode[], pos, end)
    }
    return isAddedParentheses(value) ? withoutAddedParentheses(value.type) : value
  }

  const childOf = (node: ForeignNode, kind: SyntaxKind, property: string) => {
    const child = ownChildOf(node, kind, property)
    const isBuilt = node.pos < 0
    return isBuilt ? withoutAddedParentheses(child) : child
  }

  const ownChildOf = (node: ForeignNode, kind: SyntaxKind, property: string): unknown => {
    const classic = node as ClassicNode
    switch (kind) {
      // Classic nodes keep `?` and `!` in separate properties that 7.1 merges into `postfixToken`.
      case SyntaxKind.PropertySignature:
      case SyntaxKind.PropertyDeclaration:
      case SyntaxKind.MethodSignature:
      case SyntaxKind.MethodDeclaration:
        return property === 'postfixToken'
          ? (classic.questionToken ?? classic.exclamationToken)
          : classic[property]
      case SyntaxKind.TypeParameter:
        return classic[property === 'defaultType' ? 'default' : property]
      case SyntaxKind.SyntaxList:
        return classic[property === 'children' ? '_children' : property]
      case SyntaxKind.ModuleDeclaration:
        return property === 'modifiers' && classic.flags & nestedNamespaceFlag
          ? nestedNamespaceModifiers(classic)
          : classic[property]
      case SyntaxKind.ImportAttributes:
        return classic[property === 'attributes' ? 'elements' : property]
      case SyntaxKind.JsxOpeningElement:
      case SyntaxKind.JsxSelfClosingElement:
      case SyntaxKind.JsxClosingElement:
        return property === 'tagName' ? jsxName(classic, property) : classic[property]
      case SyntaxKind.JsxAttribute:
        return property === 'name' ? jsxName(classic, property) : classic[property]
      case SyntaxKind.JSDoc:
        return property === 'comment' ? jsDocComment(classic) : classic[property]
      case SyntaxKind.JSDocTypeLiteral:
        return classic[property === 'jsdocPropertyTags' ? 'jsDocPropertyTags' : property]
      case SyntaxKind.JSDocImplementsTag:
      case SyntaxKind.JSDocAugmentsTag:
        if (property === 'comment') return jsDocTagComment(classic, kind)
        return classic[property === 'className' ? 'class' : property]
      default:
        if (
          property === 'comment' &&
          kind >= SyntaxKind.FirstJSDocTagNode &&
          kind <= SyntaxKind.LastJSDocTagNode
        )
          return jsDocTagComment(classic, kind)
        return classic[property]
    }
  }

  // Classic parsers keep the quote style only in the source text.
  const stringLiteralFlags = (node: ClassicNode, foreign: ForeignNode) =>
    (isSingleQuoted(foreign) ? TokenFlags.SingleQuote : 0) |
    (node.hasExtendedUnicodeEscape ? TokenFlags.ExtendedUnicodeEscape : 0) |
    (node.isUnterminated ? TokenFlags.Unterminated : 0)

  // Classic parsers normalize bigint text and do not keep its numeric flags.
  const bigIntLiteralFlags = (node: ClassicNode) => {
    const text =
      node.pos < 0
        ? (node.text as string)
        : (node as ClassicNode & { getText: () => string }).getText()
    let flags = text.includes('_') ? TokenFlags.ContainsSeparator : TokenFlags.None
    switch (text.slice(0, 2).toLowerCase()) {
      case '0x':
        flags |= TokenFlags.HexSpecifier
        break
      case '0b':
        flags |= TokenFlags.BinarySpecifier
        break
      case '0o':
        flags |= TokenFlags.OctalSpecifier
        break
    }
    return flags
  }

  const isSingleQuoted = (node: ForeignNode) => {
    const isBuilt = node.pos < 0
    if (isBuilt) return (node as ClassicNode).singleQuote === true
    let sourceFile: ForeignNode = node
    while (sourceFile.parent !== undefined) sourceFile = sourceFile.parent
    const text = (sourceFile as ClassicNode).text
    const start = (node as ClassicNode & { getStart: (file: ForeignNode) => number }).getStart(
      sourceFile,
    )
    return typeof text === 'string' && text.charAt(start) === "'"
  }

  const dataOf = (node: ForeignNode, kind: SyntaxKind, property: DataProperty): unknown => {
    const classic = node as ClassicNode
    switch (property) {
      case 'text':
        switch (kind) {
          case SyntaxKind.Identifier:
          case SyntaxKind.PrivateIdentifier:
            return synthesizedKinds.has(node) ? classic.text : ts.idText(classic as never)
          case SyntaxKind.JsxText:
          case SyntaxKind.JSDocText:
          case SyntaxKind.JSDocLink:
          case SyntaxKind.JSDocLinkPlain:
          case SyntaxKind.JSDocLinkCode:
          case SyntaxKind.StringLiteral:
          case SyntaxKind.NumericLiteral:
          case SyntaxKind.BigIntLiteral:
          case SyntaxKind.RegularExpressionLiteral:
          case SyntaxKind.NoSubstitutionTemplateLiteral:
          case SyntaxKind.TemplateHead:
          case SyntaxKind.TemplateMiddle:
          case SyntaxKind.TemplateTail:
            return classic.text
          default:
            return undefined
        }
      case 'rawText':
        return kind === SyntaxKind.TemplateHead ||
          kind === SyntaxKind.TemplateMiddle ||
          kind === SyntaxKind.TemplateTail
          ? classic.rawText
          : undefined
      case 'templateFlags':
        return kind === SyntaxKind.TemplateHead ||
          kind === SyntaxKind.TemplateMiddle ||
          kind === SyntaxKind.TemplateTail
          ? tokenFlagsOf((classic.templateFlags as number | undefined) ?? 0) |
              (classic.hasExtendedUnicodeEscape ? TokenFlags.ExtendedUnicodeEscape : 0)
          : undefined
      case 'tokenFlags':
        switch (kind) {
          case SyntaxKind.StringLiteral:
            return stringLiteralFlags(classic, node)
          case SyntaxKind.NumericLiteral:
            return tokenFlagsOf((classic.numericLiteralFlags as number | undefined) ?? 0)
          case SyntaxKind.BigIntLiteral:
            return bigIntLiteralFlags(classic)
          default:
            return 0
        }
      case 'operator':
        return kind === SyntaxKind.PrefixUnaryExpression ||
          kind === SyntaxKind.PostfixUnaryExpression ||
          kind === SyntaxKind.TypeOperator
          ? syntaxKindOf(classic.operator as number)
          : undefined
      case 'token':
        switch (kind) {
          case SyntaxKind.HeritageClause:
            return syntaxKindOf(classic.token as number)
          case SyntaxKind.ImportAttributes:
            // TypeScript 4.9 only has `assert { ... }` clauses, without a `token`.
            return classic.token === undefined
              ? SyntaxKind.AssertKeyword
              : syntaxKindOf(classic.token as number)
          default:
            return undefined
        }
      case 'keyword':
        return kind === SyntaxKind.ModuleDeclaration
          ? classic.flags & namespaceFlag
            ? SyntaxKind.NamespaceKeyword
            : SyntaxKind.ModuleKeyword
          : undefined
      case 'keywordToken':
        return kind === SyntaxKind.MetaProperty
          ? syntaxKindOf(classic.keywordToken as number)
          : undefined
      case 'phaseModifier':
        if (kind !== SyntaxKind.ImportClause) return undefined
        // `phaseModifier` replaced `isTypeOnly` on import clauses in TypeScript 5.9.
        if (classic.phaseModifier !== undefined)
          return syntaxKindOf(classic.phaseModifier as number)
        return classic.isTypeOnly ? SyntaxKind.TypeKeyword : undefined
      case 'isTypeOnly':
      case 'isTypeOf':
      case 'isExportEquals':
      case 'multiLine':
      case 'isArrayType':
      case 'isBracketed':
      case 'isNameFirst':
      case 'containsOnlyTriviaWhiteSpaces':
        return classic[property] === true
    }
  }

  const fileReferences = (sourceFile: ClassicNode, list: string): readonly FileReference[] =>
    ((sourceFile[list] as readonly Readonly<Record<string, unknown>>[] | undefined) ?? []).map(
      (reference) => ({
        pos: reference.pos as number,
        end: reference.end as number,
        fileName: reference.fileName as string,
        resolutionMode: (reference.resolutionMode as number | undefined) ?? 0,
        preserve: reference.preserve === true,
      }),
    )

  const adapter: ForeignAstAdapter = {
    kindOf: (node) => synthesizedKinds.get(node) ?? syntaxKindOf(node.kind),
    nodeFlagsOf: (node) => synthesizedFlags.get(node) ?? flagsOf(node),
    posOf,
    childOf,
    dataOf,
    sourceFile: {
      fileName: (sourceFile) => (sourceFile as ClassicNode).fileName as string,
      path: (sourceFile) => (sourceFile as ClassicNode).path as string,
      text: (sourceFile) => (sourceFile as ClassicNode).text as string,
      languageVariant: (sourceFile) =>
        languageVariantOf((sourceFile as ClassicNode).languageVariant as number) as LanguageVariant,
      scriptKind: (sourceFile) =>
        scriptKindOf((sourceFile as ClassicNode).scriptKind as number) as ScriptKind,
      isDeclarationFile: (sourceFile) => (sourceFile as ClassicNode).isDeclarationFile === true,
      fileReferences: (sourceFile, list) => fileReferences(sourceFile as ClassicNode, list),
      recorded: (sourceFile, property) => {
        const value = (sourceFile as ClassicNode)[property]
        switch (property) {
          case 'imports':
          case 'moduleAugmentations':
          case 'ambientModuleNames':
            return value ?? []
          default:
            return value
        }
      },
      getLineStarts: (sourceFile) => ts.getLineStarts(sourceFile as never),
    },
  }
  const ast = createForeignAst(adapter)

  // Classic parsers leave `parent` unset until the binder runs. Setting it here is
  // what the binder does later anyway, so the tree is left as TypeScript would leave it.
  const setParents = (node: ClassicNode) => {
    ts.forEachChild(node as never, (child: ClassicNode) => {
      if (child.parent === undefined) (child as { parent?: unknown }).parent = node
      setParents(child)
    })
    for (const jsDoc of (node.jsDoc as ClassicNode[] | undefined) ?? []) {
      if (jsDoc.parent === undefined) (jsDoc as { parent?: unknown }).parent = node
      setParents(jsDoc)
    }
  }

  // Classic TypeScript marks the ancestors of a node with a syntax error only when it asks
  // for them, and stops at the first child that has one.
  const markErrors = (node: ClassicNode) => {
    ts.forEachChild(node as never, markErrors)
    ts.containsParseError(node as never)
  }

  return {
    ...ast,
    /** Completes the error flags of a file with syntax errors, before any of its nodes is wrapped. */
    markErrors,
    wrapSourceFile: (sourceFile: ForeignNode) => {
      const statements = (sourceFile as ClassicNode).statements as readonly ClassicNode[]
      const endOfFile = (sourceFile as ClassicNode).endOfFileToken as ClassicNode
      if ((statements[0] ?? endOfFile).parent === undefined) setParents(sourceFile as ClassicNode)
      return ast.wrapSourceFile(sourceFile)
    },
  }
}
