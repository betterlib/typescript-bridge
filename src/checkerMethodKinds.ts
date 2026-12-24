import type {
  Checker,
  CheckerMethod,
  Symbol as CheckerSymbol,
  IndexInfo,
  Signature,
  Type,
  TypePredicate,
} from './checker'
import type { Node } from './typescript71/dist/ast/ast.js'
import type { NodeBuilderFlags } from './typescript71/enums/nodeBuilderFlags.js'
import type { SymbolFlags } from './typescript71/enums/symbolFlags.js'
import type { SymbolFormatFlags } from './typescript71/enums/symbolFormatFlags.js'
import type { SyntaxKind } from './typescript71/enums/syntaxKind.js'
import type { TypeFlags } from './typescript71/enums/typeFlags.js'
import type { TypeFormatFlags } from './typescript71/enums/typeFormatFlags.js'

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

type ArgumentKindOf<T> = [T] extends [Node]
  ? 'node'
  : [T] extends [CheckerSymbol]
    ? 'symbol'
    : [T] extends [Type]
      ? 'type'
      : [T] extends [Signature]
        ? 'signature'
        : [T] extends [IndexInfo]
          ? 'indexInfo'
          : Same<T, SymbolFlags> extends true
            ? 'symbolFlags'
            : Same<T, TypeFlags> extends true
              ? 'typeFlags'
              : Same<T, TypeFormatFlags> extends true
                ? 'typeFormatFlags'
                : Same<T, SymbolFormatFlags> extends true
                  ? 'symbolFormatFlags'
                  : Same<T, NodeBuilderFlags> extends true
                    ? 'nodeBuilderFlags'
                    : Same<T, SyntaxKind> extends true
                      ? 'syntaxKind'
                      : 'value'

export type ObjectKind = 'symbol' | 'type' | 'signature' | 'indexInfo' | 'typePredicate' | 'node'

type ObjectKindOf<T> = [T] extends [CheckerSymbol]
  ? 'symbol'
  : [T] extends [Type]
    ? 'type'
    : [T] extends [Signature]
      ? 'signature'
      : [T] extends [IndexInfo]
        ? 'indexInfo'
        : [T] extends [TypePredicate]
          ? 'typePredicate'
          : [T] extends [Node]
            ? 'node'
            : never

type ResultKindOf<T> = [T] extends [
  | string
  | number
  | boolean
  | undefined
  | ReturnType<Checker['getSymbolsOfParameterPropertyDeclaration']>,
]
  ? 'value'
  : [T] extends [readonly (infer Item)[]]
    ? [ObjectKindOf<Item>] extends [never]
      ? 'value'
      : `${ObjectKindOf<Item>}[]`
    : undefined extends T
      ? NonNullable<T> extends readonly (infer Item)[]
        ? `${ObjectKindOf<Item>}[]?`
        : `${ObjectKindOf<NonNullable<T>>}?`
      : ObjectKindOf<T>

// Mapping over a type parameter is what keeps the result a tuple.
type ArgumentKindsOf<Args extends readonly unknown[]> = {
  readonly [Index in keyof Args]-?: ArgumentKindOf<Exclude<Args[Index], undefined>>
}

type MethodKinds<Method extends (...args: never) => unknown> = {
  readonly args: ArgumentKindsOf<Parameters<Method>>
  readonly result: ResultKindOf<ReturnType<Method>>
}

/**
 * What each checker method takes and returns, which is all a backend needs to forward it to
 * the installed TypeScript. The kinds are checked against the `Checker` type: a missing
 * method or a wrong kind does not compile.
 */
export const checkerMethodKinds = {
  getSymbolAtLocation: { args: ['node'], result: 'symbol?' },
  getSymbolOfNode: { args: ['node'], result: 'symbol?' },
  getSymbolOfDeclaration: { args: ['node'], result: 'symbol' },
  // The kinds of the overload for lists, which the types show last.
  getSymbolOfSourceFile: { args: ['value'], result: 'value' },
  getSymbolAtPosition: { args: ['value', 'value'], result: 'value' },
  getReferencesToSymbolInFile: { args: ['value', 'symbol'], result: 'value' },
  getTypeAtLocation: { args: ['node'], result: 'type' },
  getTypeAtPosition: { args: ['value', 'value'], result: 'value' },
  getTypeOfSymbol: { args: ['symbol'], result: 'type' },
  getTypeOfSymbolAtLocation: { args: ['symbol', 'node'], result: 'type' },
  getNonMissingTypeOfSymbol: { args: ['symbol'], result: 'type' },
  getDeclaredTypeOfSymbol: { args: ['symbol'], result: 'type' },
  getTypeFromTypeNode: { args: ['node'], result: 'type' },
  getContextualType: { args: ['node'], result: 'type?' },
  getContextualTypeForArgumentAtIndex: { args: ['node', 'value'], result: 'type?' },
  getTypeOfAssignmentPattern: { args: ['node'], result: 'type?' },
  getShorthandAssignmentValueSymbol: { args: ['node'], result: 'symbol?' },
  getSymbolsOfParameterPropertyDeclaration: { args: ['node'], result: 'value' },
  getResolvedSymbol: { args: ['node'], result: 'symbol?' },
  getAmbientModules: { args: [], result: 'symbol[]' },
  getExportSpecifierLocalTargetSymbol: { args: ['node'], result: 'symbol?' },
  getPropertySymbolOfDestructuringAssignment: { args: ['node'], result: 'symbol?' },
  getJsxIntrinsicTagNamesAt: { args: ['node'], result: 'symbol[]' },
  getAliasedSymbol: { args: ['symbol'], result: 'symbol' },
  getImmediateAliasedSymbol: { args: ['symbol'], result: 'symbol?' },
  getExportSymbolOfSymbol: { args: ['symbol'], result: 'symbol' },
  getTargetSymbol: { args: ['symbol'], result: 'symbol' },
  getSymbolFlags: { args: ['symbol', 'value'], result: 'value' },
  getExportsOfModule: { args: ['symbol'], result: 'symbol[]' },
  getMemberInModuleExports: { args: ['symbol', 'value'], result: 'symbol?' },
  getRootSymbols: { args: ['symbol'], result: 'symbol[]' },
  getMergedSymbol: { args: ['symbol'], result: 'symbol' },
  getParentOfSymbol: { args: ['symbol'], result: 'symbol?' },
  getFullyQualifiedName: { args: ['symbol'], result: 'value' },
  getSymbolsInScope: { args: ['node', 'symbolFlags'], result: 'symbol[]' },
  resolveName: { args: ['value', 'symbolFlags', 'node', 'value'], result: 'symbol?' },
  getPropertiesOfType: { args: ['type'], result: 'symbol[]' },
  getPropertyOfType: { args: ['type', 'value'], result: 'symbol?' },
  getPrivateIdentifierPropertyOfType: { args: ['type', 'value', 'node'], result: 'symbol?' },
  getTypeOfPropertyOfType: { args: ['type', 'value'], result: 'type?' },
  getIndexInfosOfType: { args: ['type'], result: 'indexInfo[]' },
  getIndexInfoOfType: { args: ['type', 'value'], result: 'indexInfo?' },
  getIndexTypeOfType: { args: ['type', 'value'], result: 'type?' },
  getSignaturesOfType: { args: ['type', 'value'], result: 'signature[]' },
  getResolvedSignature: { args: ['node'], result: 'signature' },
  getSignatureFromDeclaration: { args: ['node'], result: 'signature' },
  getReturnTypeOfSignature: { args: ['signature'], result: 'type' },
  getParameterType: { args: ['signature', 'value'], result: 'type' },
  getTypeArgumentsForResolvedSignature: { args: ['signature'], result: 'type[]' },
  getTypePredicateOfSignature: { args: ['signature'], result: 'typePredicate?' },
  getRestTypeOfSignature: { args: ['signature'], result: 'type' },
  isUnknownSignature: { args: ['signature'], result: 'value' },
  getBaseTypes: { args: ['type'], result: 'type[]' },
  getApparentType: { args: ['type'], result: 'type' },
  getReducedType: { args: ['type'], result: 'type' },
  getConstraintOfTypeParameter: { args: ['type'], result: 'type?' },
  getDefaultFromTypeParameter: { args: ['type'], result: 'type?' },
  getBaseTypeOfLiteralType: { args: ['type'], result: 'type' },
  getNonNullableType: { args: ['type'], result: 'type' },
  getNullableType: { args: ['type', 'typeFlags'], result: 'type' },
  getWidenedType: { args: ['type'], result: 'type' },
  getAwaitedType: { args: ['type'], result: 'type?' },
  getBaseConstraintOfType: { args: ['type'], result: 'type?' },
  getTypeArguments: { args: ['type'], result: 'type[]' },
  isTypeAssignableTo: { args: ['type', 'type'], result: 'value' },
  isArrayType: { args: ['type'], result: 'value' },
  isTupleType: { args: ['type'], result: 'value' },
  isTupleTypeTarget: { args: ['type'], result: 'value' },
  isArrayLikeType: { args: ['type'], result: 'value' },
  isOptionalParameter: { args: ['node'], result: 'value' },
  isValidPropertyAccess: { args: ['node', 'value'], result: 'value' },
  isImplementationOfOverload: { args: ['node'], result: 'value' },
  isContextSensitive: { args: ['node'], result: 'value' },
  isUnknownSymbol: { args: ['symbol'], result: 'value' },
  isUndefinedSymbol: { args: ['symbol'], result: 'value' },
  isArgumentsSymbol: { args: ['symbol'], result: 'value' },
  isReadonlySymbol: { args: ['symbol'], result: 'value' },
  getConstantValue: { args: ['node'], result: 'value' },
  getDocumentationCommentOfSymbol: { args: ['symbol'], result: 'value' },
  getJsDocTagsOfSymbol: { args: ['symbol'], result: 'value' },
  getAnyType: { args: [], result: 'type' },
  getStringType: { args: [], result: 'type' },
  getNumberType: { args: [], result: 'type' },
  getBooleanType: { args: [], result: 'type' },
  getVoidType: { args: [], result: 'type' },
  getUndefinedType: { args: [], result: 'type' },
  getNullType: { args: [], result: 'type' },
  getNeverType: { args: [], result: 'type' },
  getUnknownType: { args: [], result: 'type' },
  getBigIntType: { args: [], result: 'type' },
  getESSymbolType: { args: [], result: 'type' },
  getNonPrimitiveType: { args: [], result: 'type' },
  getTrueType: { args: [], result: 'type' },
  getFalseType: { args: [], result: 'type' },
  getStringLiteralType: { args: ['value'], result: 'type' },
  getNumberLiteralType: { args: ['value'], result: 'type' },
  getBigIntLiteralType: { args: ['value'], result: 'type' },
  typeToString: { args: ['type', 'node', 'typeFormatFlags'], result: 'value' },
  symbolToString: {
    args: ['symbol', 'node', 'symbolFlags', 'symbolFormatFlags'],
    result: 'value',
  },
  signatureToString: { args: ['signature', 'node', 'typeFormatFlags'], result: 'value' },
  typePredicateToString: { args: ['value', 'node', 'typeFormatFlags'], result: 'value' },
  typeToTypeNode: { args: ['type', 'node', 'nodeBuilderFlags'], result: 'node?' },
  signatureToSignatureDeclaration: {
    args: ['signature', 'syntaxKind', 'node', 'nodeBuilderFlags'],
    result: 'node?',
  },
  symbolToEntityName: {
    args: ['symbol', 'symbolFlags', 'node', 'nodeBuilderFlags'],
    result: 'node?',
  },
  symbolToExpression: {
    args: ['symbol', 'symbolFlags', 'node', 'nodeBuilderFlags'],
    result: 'node?',
  },
  symbolToParameterDeclaration: { args: ['symbol', 'node', 'nodeBuilderFlags'], result: 'node?' },
  symbolToTypeParameterDeclarations: {
    args: ['symbol', 'node', 'nodeBuilderFlags'],
    result: 'node[]?',
  },
  typeParameterToDeclaration: { args: ['type', 'node', 'nodeBuilderFlags'], result: 'node?' },
  indexInfoToIndexSignatureDeclaration: {
    args: ['indexInfo', 'node', 'nodeBuilderFlags'],
    result: 'node?',
  },
} as const satisfies { readonly [Method in CheckerMethod]: MethodKinds<Checker[Method]> }

type Kinds = (typeof checkerMethodKinds)[CheckerMethod]

export type ArgumentKind = Kinds['args'][number]

export type ResultKind = Kinds['result']

export const checkerMethods = Object.keys(checkerMethodKinds) as readonly CheckerMethod[]
