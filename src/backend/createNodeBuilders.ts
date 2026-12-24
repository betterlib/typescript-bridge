import { toDetachedTree } from '../ast/toDetachedTree'
import { type Checker, type Symbol as CheckerSymbol, UnavailableError } from '../checker'
import {
  createBindingElement,
  createElementAccessExpression,
  createIdentifier,
  createIndexSignatureDeclaration,
  createNumericLiteral,
  createParameterDeclaration,
  createPropertyAccessExpression,
  createQualifiedName,
  createStringLiteral,
  createToken,
  createTypeParameterDeclaration,
} from '../typescript71/dist/ast/factory.generated.js'
import {
  type BindingName,
  type ClassDeclaration,
  type ClassExpression,
  type EntityName,
  type Expression,
  type FunctionTypeNode,
  type Identifier,
  type InterfaceDeclaration,
  isBindingElement,
  isClassDeclaration,
  isClassExpression,
  isIdentifier,
  isIndexSignatureDeclaration,
  isInterfaceDeclaration,
  isParameterDeclaration,
  isTypeAliasDeclaration,
  isTypeParameterDeclaration,
  isTypeReferenceNode,
  type ModifierLike,
  type Node,
  type SignatureDeclaration,
  type TypeAliasDeclaration,
} from '../typescript71/dist/ast/index.js'
import { isIdentifierText } from '../typescript71/dist/ast/scanner.js'
import { visitEachChild } from '../typescript71/dist/ast/visitor.js'
import { NodeBuilderFlags } from '../typescript71/enums/nodeBuilderFlags.js'
import { NodeFlags } from '../typescript71/enums/nodeFlags.js'
import { SymbolFlags } from '../typescript71/enums/symbolFlags.js'
import { SyntaxKind } from '../typescript71/enums/syntaxKind.js'
import { TokenFlags } from '../typescript71/enums/tokenFlags.js'
import type { createAccessibleNames } from './accessibleSymbolName'
import { functionTypeParametersOf } from './functionTypeParametersOf'

type Builder =
  | 'symbolToEntityName'
  | 'symbolToExpression'
  | 'symbolToParameterDeclaration'
  | 'symbolToTypeParameterDeclarations'
  | 'typeParameterToDeclaration'
  | 'indexInfoToIndexSignatureDeclaration'

type Names = Pick<ReturnType<typeof createAccessibleNames>, 'chainAt'> & {
  nameOf: (symbol: CheckerSymbol) => string
}

const typeParameterModifiers = [
  SyntaxKind.ConstKeyword,
  SyntaxKind.InKeyword,
  SyntaxKind.OutKeyword,
] as const

const declarationsOf = (symbol: CheckerSymbol) =>
  symbol.declarations.flatMap((handle) => handle.resolve() ?? [])

const isGenericDeclaration = (
  node: Node,
): node is ClassDeclaration | ClassExpression | InterfaceDeclaration | TypeAliasDeclaration =>
  isClassDeclaration(node) ||
  isClassExpression(node) ||
  isInterfaceDeclaration(node) ||
  isTypeAliasDeclaration(node)

const withoutInitializers = <T extends Node>(node: T): T => {
  const visited = visitEachChild(node, withoutInitializers) as Node
  return (
    isBindingElement(visited)
      ? createBindingElement(visited.dotDotDotToken, visited.propertyName, visited.name)
      : visited
  ) as T
}

const elementAccess = (expression: Expression, member: CheckerSymbol, name: string) => {
  const key = name.startsWith('[') ? name.slice(1, -1) : name
  const isQuoted = /^["']/.test(key)
  const isEnumMember = (member.flags & SymbolFlags.EnumMember) !== 0
  const argument =
    // 7.1 puts the quotes of an enum member's name into an identifier.
    isQuoted && !isEnumMember
      ? createStringLiteral(
          key.slice(1, -1).replace(/\\(.)/gs, '$1'),
          key.startsWith("'") ? TokenFlags.SingleQuote : TokenFlags.None,
        )
      : String(Number(key)) === key
        ? createNumericLiteral(key, TokenFlags.None)
        : createIdentifier(key)
  return createElementAccessExpression(expression, undefined, argument, NodeFlags.None)
}

/** Builds the nodes that TypeScript 7.0 has no methods for, out of the type nodes it can build. */
export const createNodeBuilders = (
  { chainAt, nameOf }: Names,
  checker: () => Checker,
  version: string,
): Pick<Checker, Builder> => {
  const chainOf = (
    asker: 'symbolToEntityName' | 'symbolToExpression',
    symbol: CheckerSymbol,
    meaning: SymbolFlags,
    node: Node | undefined,
    flags: NodeBuilderFlags = NodeBuilderFlags.None,
  ) => {
    const isQualified = node !== undefined || (flags & NodeBuilderFlags.UseFullyQualifiedType) !== 0
    const onlyRequiredModules = (flags & NodeBuilderFlags.UseOnlyExternalAliasing) !== 0
    const chain = isQualified
      ? chainAt(symbol, node, { meaning, onlyRequiredModules, asker })
      : [symbol]
    const parts = chain.length === 0 ? [symbol] : chain
    const allowsAnonymous = (flags & NodeBuilderFlags.AllowAnonymousIdentifier) !== 0
    const isAnonymous = (part: CheckerSymbol) => nameOf(part).startsWith('(Anonymous ')
    return !allowsAnonymous && parts.some(isAnonymous) ? undefined : parts
  }

  return {
    symbolToEntityName: (symbol, meaning, enclosingDeclaration, flags) => {
      const name = chainOf('symbolToEntityName', symbol, meaning, enclosingDeclaration, flags)
        ?.map((part): EntityName => createIdentifier(nameOf(part)))
        .reduce((left, right) => createQualifiedName(left, right as Identifier))
      return name && toDetachedTree(name)
    },
    symbolToExpression: (symbol, meaning, enclosingDeclaration, flags) => {
      const chain = chainOf('symbolToExpression', symbol, meaning, enclosingDeclaration, flags)
      if (chain === undefined) return undefined
      const [first = symbol, ...members] = chain
      const isModule = first.name.startsWith('"') && (first.flags & SymbolFlags.Module) !== 0
      const start = isModule
        ? createStringLiteral(
            checker().symbolToString(first, enclosingDeclaration).slice(1, -1),
            TokenFlags.None,
          )
        : createIdentifier(nameOf(first))
      return toDetachedTree(
        members.reduce<Expression>((expression, member) => {
          const name = nameOf(member)
          return isIdentifierText(name.replace(/^#/, ''))
            ? createPropertyAccessExpression(
                expression,
                undefined,
                createIdentifier(name),
                NodeFlags.None,
              )
            : elementAccess(expression, member, name)
        }, start),
      )
    },
    symbolToParameterDeclaration: (symbol, enclosingDeclaration, flags) => {
      const declaration = declarationsOf(symbol).find(isParameterDeclaration)
      if (declaration === undefined)
        throw new UnavailableError('checker.symbolToParameterDeclaration', version)

      const signature = checker().getSignatureFromDeclaration(declaration.parent)
      const isDeclared = [...signature.getParameters(), signature.getThisParameter()].includes(
        symbol,
      )
      if (isDeclared) {
        const written = checker().signatureToSignatureDeclaration(
          signature,
          SyntaxKind.FunctionType,
          enclosingDeclaration,
          flags,
        ) as FunctionTypeNode | undefined
        const index = (declaration.parent as SignatureDeclaration).parameters.indexOf(declaration)
        const node = written?.parameters[index]
        return node && toDetachedTree(node)
      }

      // The parameter of an instantiated signature, which has no declaration of its own to ask with.
      const type = checker().typeToTypeNode(
        checker().getTypeOfSymbol(symbol),
        enclosingDeclaration,
        flags,
      )
      const questionToken = checker().isOptionalParameter(declaration)
        ? createToken(SyntaxKind.QuestionToken)
        : undefined
      return (
        type &&
        toDetachedTree(
          createParameterDeclaration(
            undefined,
            declaration.dotDotDotToken,
            withoutInitializers<BindingName>(declaration.name),
            questionToken,
            type,
          ),
        )
      )
    },
    symbolToTypeParameterDeclarations: (symbol, enclosingDeclaration, flags) => {
      const parameters =
        functionTypeParametersOf(symbol, checker()) ??
        // The declarations of a merged interface share their type parameters.
        new Set(
          declarationsOf(checker().getTargetSymbol(symbol))
            .filter(isGenericDeclaration)
            .flatMap(({ typeParameters }) => typeParameters ?? [])
            .map((node) => checker().getTypeAtLocation(node))
            .filter((type) => type.isTypeParameter()),
        )
      const nodes = [...parameters].map((parameter) =>
        checker().typeParameterToDeclaration(parameter, enclosingDeclaration, flags),
      )
      const written = nodes.filter((node) => node !== undefined)
      return written.length === 0 || written.length < nodes.length ? undefined : written
    },
    typeParameterToDeclaration: (parameter, enclosingDeclaration, flags) => {
      const typeNodeOf = (type: Parameters<Checker['typeToTypeNode']>[0]) =>
        checker().typeToTypeNode(type, enclosingDeclaration, flags)
      const symbol = parameter.getSymbol()
      const declarations =
        symbol === undefined ? [] : declarationsOf(symbol).filter(isTypeParameterDeclaration)
      const kinds = declarations.flatMap(
        ({ modifiers }) => modifiers?.map(({ kind }) => kind) ?? [],
      )
      const modifiers = typeParameterModifiers
        .filter((kind) => kinds.includes(kind))
        .map((kind): ModifierLike => createToken(kind))
      const constraint = checker().getConstraintOfTypeParameter(parameter)
      const defaultType = declarations.find((node) => node.defaultType)?.defaultType
      const name = typeNodeOf(parameter)
      const constraintNode = constraint && typeNodeOf(constraint)
      const defaultNode = defaultType && typeNodeOf(checker().getTypeFromTypeNode(defaultType))
      const isComplete =
        (constraintNode === undefined) === (constraint === undefined) &&
        (defaultNode === undefined) === (defaultType === undefined)
      if (!isComplete || name === undefined || !isTypeReferenceNode(name)) return undefined
      return toDetachedTree(
        createTypeParameterDeclaration(
          modifiers.length === 0 ? undefined : modifiers,
          name.typeName as Identifier,
          constraintNode,
          undefined,
          defaultNode,
        ),
      )
    },
    indexInfoToIndexSignatureDeclaration: (info, enclosingDeclaration, flags) => {
      const typeNodeOf = (type: Parameters<Checker['typeToTypeNode']>[0]) =>
        checker().typeToTypeNode(type, enclosingDeclaration, flags)
      const declaration = info.declaration?.resolve()
      const name =
        declaration && isIndexSignatureDeclaration(declaration)
          ? declaration.parameters[0]?.name
          : undefined
      const keyType = typeNodeOf(info.keyType)
      const valueType = typeNodeOf(info.valueType)
      return (
        keyType &&
        valueType &&
        toDetachedTree(
          createIndexSignatureDeclaration(
            info.isReadonly ? [createToken(SyntaxKind.ReadonlyKeyword)] : undefined,
            [
              createParameterDeclaration(
                undefined,
                undefined,
                createIdentifier(name && isIdentifier(name) ? name.text : 'x'),
                undefined,
                keyType,
              ),
            ],
            valueType,
          ),
        )
      )
    },
  }
}
