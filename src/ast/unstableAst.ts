import type { FileReference } from '../typescript71/dist/ast/ast'
import { LanguageVariant } from '../typescript71/enums/languageVariant.js'
import { NodeFlags } from '../typescript71/enums/nodeFlags.js'
import { ScriptKind } from '../typescript71/enums/scriptKind.js'
import { SyntaxKind } from '../typescript71/enums/syntaxKind.js'
import { TokenFlags } from '../typescript71/enums/tokenFlags.js'
import { createForeignAst, type DataProperty, type ForeignNode } from './createForeignAst'
import { createEnumTranslator, createFlagTranslator } from './enumTranslator'

type EnumObject = Readonly<Record<string, string | number>>

/** The enums of `typescript/unstable/ast` (TypeScript 7.0) that presenting its AST needs. */
export type UnstableAstModule = {
  SyntaxKind: EnumObject
  NodeFlags: EnumObject
  TokenFlags: EnumObject
  LanguageVariant: EnumObject
  ScriptKind: EnumObject
}

type UnstableNode = ForeignNode &
  Readonly<Record<string, unknown>> & {
    forEachChild: (visit: (child: ForeignNode) => void) => void
  }

type UnstableSourceFile = UnstableNode & {
  getLineStarts: () => readonly number[]
}

/**
 * Presents TypeScript 7.0's syntax trees with TypeScript 7.1's AST shape. 7.0 nodes
 * already have 7.1's property names, so only enum values need translating.
 */
export const createUnstableAst = (module: UnstableAstModule) => {
  const syntaxKindOf = createEnumTranslator(
    module.SyntaxKind,
    SyntaxKind as unknown as EnumObject,
    SyntaxKind.Unknown,
  )
  const foreignSyntaxKindOf = createEnumTranslator(
    SyntaxKind as unknown as EnumObject,
    module.SyntaxKind,
    module.SyntaxKind.Unknown as number,
  )
  const nodeFlagsOf = createFlagTranslator(
    module.NodeFlags,
    NodeFlags as unknown as EnumObject,
  ) as (flags: number) => NodeFlags
  const tokenFlagsOf = createFlagTranslator(module.TokenFlags, TokenFlags as unknown as EnumObject)
  const languageVariantOf = createEnumTranslator(
    module.LanguageVariant,
    LanguageVariant as unknown as EnumObject,
    LanguageVariant.Standard,
  )
  const scriptKindOf = createEnumTranslator(
    module.ScriptKind,
    ScriptKind as unknown as EnumObject,
    ScriptKind.Unknown,
  )

  const dataOf = (node: ForeignNode, _kind: SyntaxKind, property: DataProperty): unknown => {
    const value = (node as UnstableNode)[property]
    switch (property) {
      case 'operator':
      case 'token':
      case 'keyword':
      case 'keywordToken':
      case 'phaseModifier':
        return value === undefined ? undefined : syntaxKindOf(value as number)
      case 'templateFlags':
      case 'tokenFlags':
        return value === undefined ? undefined : tokenFlagsOf(value as number)
      default:
        return value
    }
  }

  // Reading `jsdocPropertyTags` on a 7.0 node returns only the first tag, as on 7.1,
  // although the literal holds every tag. Collect them all, as classic presents them.
  const propertyTags = new WeakMap<ForeignNode, readonly ForeignNode[]>()
  const jsdocPropertyTagsOf = (node: ForeignNode) => {
    const cached = propertyTags.get(node)
    if (cached !== undefined) return cached
    const tags: ForeignNode[] = []
    ;(node as UnstableNode).forEachChild((child) => {
      tags.push(child)
    })
    const list = Object.assign(tags, {
      pos: tags[0]?.pos ?? node.pos,
      end: tags[tags.length - 1]?.end ?? node.end,
    })
    propertyTags.set(node, list)
    return list
  }

  const ast = createForeignAst({
    kindOf: (node) => syntaxKindOf(node.kind),
    posOf: (node) => node.pos,
    nodeFlagsOf: (node) => nodeFlagsOf(node.flags),
    childOf: (node, kind, property) =>
      kind === SyntaxKind.JSDocTypeLiteral && property === 'jsdocPropertyTags'
        ? jsdocPropertyTagsOf(node)
        : (node as UnstableNode)[property],
    dataOf,
    sourceFile: {
      fileName: (sourceFile) => (sourceFile as UnstableNode).fileName as string,
      path: (sourceFile) => (sourceFile as UnstableNode).path as string,
      text: (sourceFile) => (sourceFile as UnstableNode).text as string,
      languageVariant: (sourceFile) =>
        languageVariantOf((sourceFile as UnstableNode).languageVariant as number),
      scriptKind: (sourceFile) => scriptKindOf((sourceFile as UnstableNode).scriptKind as number),
      isDeclarationFile: (sourceFile) => (sourceFile as UnstableNode).isDeclarationFile === true,
      fileReferences: (sourceFile, list) =>
        ((sourceFile as UnstableNode)[list] as readonly FileReference[] | undefined) ?? [],
      recorded: (sourceFile, property) => (sourceFile as UnstableNode)[property],
      getLineStarts: (sourceFile) => (sourceFile as UnstableSourceFile).getLineStarts(),
    },
  })
  return { ...ast, syntaxKindOf, foreignSyntaxKindOf }
}

export type UnstableAst = ReturnType<typeof createUnstableAst>
