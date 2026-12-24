import {
  type Checker,
  type CheckerMethod,
  type Symbol as CheckerSymbol,
  UnavailableError,
} from '../checker'
import {
  isExternalModuleReference,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isModuleBlock,
  isModuleDeclaration,
  isNamedImports,
  isObjectLiteralExpression,
  isSourceFile,
  isStringLiteral,
  isTypeLiteralNode,
  isVariableDeclaration,
  type Node,
  type Statement,
} from '../typescript71/dist/ast/index.js'
import { SymbolFlags } from '../typescript71/enums/symbolFlags.js'

type ChainOptions = {
  meaning: SymbolFlags
  /** Whether no aliases count but those of `import name = require('module')`. */
  onlyRequiredModules: boolean
  /** The method that needs the name, for the error if there is none to give. */
  asker: CheckerMethod
}

type NameOptions = ChainOptions & {
  /** Whether to write `Color['light blue']` as code would, rather than `Color.'light blue'`. */
  isExpression: boolean
}

type Alias = { readonly symbol: CheckerSymbol; readonly target: CheckerSymbol }

type Queries = Pick<
  Checker,
  | 'getAliasedSymbol'
  | 'getDeclaredTypeOfSymbol'
  | 'getSymbolAtLocation'
  | 'getSymbolOfNode'
  | 'getTypeOfSymbol'
  | 'resolveName'
>

const isModuleSymbol = (symbol: CheckerSymbol) =>
  symbol.declarations.some((handle) => {
    const declaration = handle.resolve()
    return (
      declaration !== undefined &&
      (isSourceFile(declaration) ||
        (isModuleDeclaration(declaration) && isStringLiteral(declaration.name)))
    )
  })

/** Whether two symbols are one, seen once with and once without the declarations of `declare global`. */
const declaresSame = (symbol: CheckerSymbol, other: CheckerSymbol) => {
  if (symbol === other) return true
  const [first] = other.declarations
  return symbol.declarations.some(
    (handle) => handle.kind === first?.kind && handle.resolve() === first.resolve(),
  )
}

const importedNames = (statement: Statement): readonly Node[] => {
  if (isImportEqualsDeclaration(statement)) return [statement.name]
  if (!isImportDeclaration(statement) || statement.importClause === undefined) return []
  const { name, namedBindings } = statement.importClause
  const named =
    namedBindings === undefined
      ? []
      : isNamedImports(namedBindings)
        ? namedBindings.elements.map((element) => element.name)
        : [namedBindings.name]
  return name === undefined ? named : [name, ...named]
}

/** The variable whose object literal or type literal has the symbol as its own. */
const variableOf = (literal: CheckerSymbol, checker: Queries) => {
  const declaration = literal.declarations[0]?.resolve()
  const parent = declaration?.parent
  if (declaration === undefined || parent === undefined || !isVariableDeclaration(parent)) return
  const isOwn =
    (isObjectLiteralExpression(declaration) && parent.initializer === declaration) ||
    (isTypeLiteralNode(declaration) && parent.type === declaration)
  return isOwn ? checker.getSymbolOfNode(parent) : undefined
}

const standsForModule = (alias: CheckerSymbol) =>
  alias.declarations.some((handle) => {
    const declaration = handle.resolve()
    return (
      declaration !== undefined &&
      isImportEqualsDeclaration(declaration) &&
      isExternalModuleReference(declaration.moduleReference)
    )
  })

/** Class members and the like, which no import can stand for. */
const isMember = (symbol: CheckerSymbol) =>
  ((symbol.getParent()?.flags ?? 0) & (SymbolFlags.Class | SymbolFlags.Interface)) !== 0

/**
 * Creates a function that tells how code at a node has to write a symbol to refer to it, such as `Outer.Inner['quoted-name']`.
 *
 * @param nameOf - Gives the name of a symbol on its own.
 */
export const createAccessibleNames = (
  nameOf: (symbol: CheckerSymbol, isExpression: boolean) => string,
  checker: Queries,
  version: string,
) => {
  const knownAliases = new WeakMap<Node, readonly Alias[]>()
  const aliasesIn = (scope: { readonly statements: readonly Statement[] } & Node) => {
    const known = knownAliases.get(scope)
    if (known !== undefined) return known
    const aliases = scope.statements
      .flatMap(importedNames)
      .map((name) => checker.getSymbolAtLocation(name))
      .filter((symbol) => symbol !== undefined)
      .map((symbol) => ({ symbol, target: checker.getAliasedSymbol(symbol) }))
    knownAliases.set(scope, aliases)
    return aliases
  }

  /** The alias for a symbol that is nearest to a node. */
  const aliasOf = (
    symbol: CheckerSymbol,
    node: Node | undefined,
    onlyRequiredModules: boolean,
  ): CheckerSymbol | undefined => {
    if (node === undefined || isMember(symbol)) return undefined
    const alias =
      isSourceFile(node) || isModuleBlock(node)
        ? aliasesIn(node).find(
            (candidate) =>
              declaresSame(candidate.target, symbol) &&
              (!onlyRequiredModules || standsForModule(candidate.symbol)),
          )?.symbol
        : undefined
    return alias ?? aliasOf(symbol, node.parent, onlyRequiredModules)
  }

  /**
   * Whether the plain name of a symbol leads to it, from inside its own namespace or from anywhere.
   * In its own namespace, an exported value has a local symbol that stands in for it.
   */
  const scopeOf = (symbol: CheckerSymbol, node: Node | undefined) => {
    if (node === undefined || isMember(symbol) || (symbol.flags & SymbolFlags.EnumMember) !== 0)
      return undefined
    const found = checker.resolveName(symbol.escapedName, SymbolFlags.All, node, false)
    if (found === undefined || !declaresSame(found, symbol)) return undefined
    return found !== symbol && found.getExportSymbol() === symbol ? 'namespace' : 'anywhere'
  }

  /** The global variable that values are read from in place of its interface, such as `Symbol` for `SymbolConstructor`. */
  const globalVariableOf = (container: CheckerSymbol, asker: CheckerMethod) => {
    const { escapedName, flags } = container
    if ((flags & SymbolFlags.Interface) === 0 || (flags & SymbolFlags.Value) !== 0) return undefined
    const global = checker.resolveName(escapedName, SymbolFlags.Type, undefined, false)
    if (global === undefined || !declaresSame(global, container)) return undefined
    const name = escapedName.replace(/Constructor$/, '')
    const variable = checker.resolveName(name, SymbolFlags.Value, undefined, false)
    const isOfInterface =
      variable !== undefined &&
      checker.getTypeOfSymbol(variable) === checker.getDeclaredTypeOfSymbol(global)
    if (isOfInterface) return variable
    // Another variable may still have that type, and there is no way to list the global ones.
    throw new UnavailableError(`checker.${asker}`, version)
  }

  const containerOf = (symbol: CheckerSymbol, { meaning, asker }: ChainOptions) => {
    const parent = symbol.getParent()
    if (parent === undefined || (symbol.flags & SymbolFlags.TypeParameter) !== 0) return undefined
    const isGlobalAugmentation = parent.escapedName === '__global'
    if (isGlobalAugmentation) return undefined
    const isLiteral = (parent.flags & (SymbolFlags.TypeLiteral | SymbolFlags.ObjectLiteral)) !== 0
    if (!isLiteral)
      return (meaning === SymbolFlags.Value ? globalVariableOf(parent, asker) : undefined) ?? parent
    return (meaning & SymbolFlags.Value) !== 0 ? variableOf(parent, checker) : undefined
  }

  /** The names that lead to a symbol. There are none for a module that nothing in scope stands for. */
  const chainOf = (
    symbol: CheckerSymbol,
    node: Node | undefined,
    options: ChainOptions,
    isContainer: boolean,
  ): readonly CheckerSymbol[] => {
    const isModule = isModuleSymbol(symbol)
    const scope = isModule ? undefined : scopeOf(symbol, node)
    const isPlainEnough = isContainer || (options.meaning & SymbolFlags.ExportValue) === 0
    if (scope === 'anywhere' || (scope === 'namespace' && isPlainEnough)) return [symbol]
    const alias = aliasOf(symbol, node, options.onlyRequiredModules)
    if (alias !== undefined) return [alias]
    if (isModule) return isContainer ? [] : [symbol]
    const container = containerOf(symbol, options)
    return [...(container === undefined ? [] : chainOf(container, node, options, true)), symbol]
  }

  const nameAt = (symbol: CheckerSymbol, node: Node, options: NameOptions) => {
    const { isExpression } = options
    const [first = symbol, ...members] = chainOf(symbol, node, options, false)
    return members.reduce(
      (written, member) => {
        const name = nameOf(member, isExpression)
        if (!isExpression) return `${written}.${name}`
        if (name.startsWith('[')) return written + name
        return /^["'\d]/.test(name) ? `${written}[${name}]` : `${written}.${name}`
      },
      nameOf(first, isExpression),
    )
  }

  return {
    nameAt,
    /** The symbols whose names, joined by dots, lead to a symbol from a node, or from outside of everything without one. */
    chainAt: (symbol: CheckerSymbol, node: Node | undefined, options: ChainOptions) =>
      chainOf(symbol, node, options, false),
  }
}
