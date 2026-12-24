import type { DocumentIdentifier, Program } from './program'
import type {
  ArrayLiteralExpression,
  CallLikeExpression,
  ConditionalTypeNode,
  Declaration,
  EntityName,
  Expression,
  Identifier,
  ImportTypeNode,
  IndexSignatureDeclaration,
  NamedTupleMember,
  Node,
  ObjectLiteralExpression,
  ParameterDeclaration,
  PropertyAccessExpression,
  QualifiedName,
  TypeNode,
  TypeParameterDeclaration,
} from './typescript71/dist/ast/ast.js'
import type { ElementFlags } from './typescript71/enums/elementFlags.js'
import type { IndexKind } from './typescript71/enums/indexKind.js'
import type { NodeBuilderFlags } from './typescript71/enums/nodeBuilderFlags.js'
import type { ObjectFlags } from './typescript71/enums/objectFlags.js'
import type { SignatureKind } from './typescript71/enums/signatureKind.js'
import type { SymbolFlags } from './typescript71/enums/symbolFlags.js'
import type { SymbolFormatFlags } from './typescript71/enums/symbolFormatFlags.js'
import type { SyntaxKind } from './typescript71/enums/syntaxKind.js'
import type { TypeFlags } from './typescript71/enums/typeFlags.js'
import type { TypeFormatFlags } from './typescript71/enums/typeFormatFlags.js'
import type { TypePredicateKind } from './typescript71/enums/typePredicateKind.js'

// These types are the parts of TypeScript 7.1's checker objects that every backend provides.
// TypeScript 7.1's own objects have all of these members, so the native backend returns them as they are.

/** A reference to a node, resolved on demand, like TypeScript 7.1's `NodeHandle`. */
export type NodeHandle<T extends Node = Node> = {
  readonly kind: SyntaxKind
  /** The file the node is in. Its spelling (case, separators) depends on the backend. */
  readonly path: string
  resolve: () => T | undefined
}

export type Symbol = {
  readonly id: number
  readonly name: string
  readonly escapedName: string
  readonly flags: SymbolFlags
  readonly declarations: readonly NodeHandle<Declaration>[]
  readonly valueDeclaration: NodeHandle<Declaration> | undefined
  getParent: () => Symbol | undefined
  getMembers: () => ReadonlyMap<string, Symbol>
  getExports: () => ReadonlyMap<string, Symbol>
  getExportSymbol: () => Symbol
  /** Asks the given checker, so the asynchronous one answers with a Promise. */
  getJsDocTags: <Result>(checker: { getJsDocTagsOfSymbol: (symbol: Symbol) => Result }) => Result
  /** Asks the given checker, so the asynchronous one answers with a Promise. */
  getDocumentationComment: <Result>(checker: {
    getDocumentationCommentOfSymbol: (symbol: Symbol) => Result
  }) => Result
}

/** A JSDoc tag such as `@param`. */
export type JSDocTagInfo = {
  /** The name of the tag, without the `@`. */
  readonly name: string
  readonly text?: string | undefined
}

// An interface, because only those can have `this is` type predicates.
export interface Type {
  readonly id: number
  readonly flags: TypeFlags
  getSymbol: () => Symbol | undefined
  getAliasSymbol: () => Symbol | undefined
  getAliasTypeArguments: () => readonly Type[]
  getProperties: () => readonly Symbol[]
  getProperty: (propertyName: string) => Symbol | undefined
  /**
   * The properties of the apparent type.
   * For a type that can be called or constructed, they include those of `Function`.
   * Before TypeScript 7.1, a union with a primitive type also has properties such as `toString`.
   */
  getApparentProperties: () => readonly Symbol[]
  getApparentType: () => Type
  /**
   * This type without its impossible parts.
   * An intersection of object types whose discriminants contradict each other becomes `never`.
   *
   * @throws {UnavailableError} On TypeScript 7.0, for a union that loses some of its members but keeps two or more.
   */
  getReducedType: () => Type
  getCallSignatures: () => readonly Signature[]
  getConstructSignatures: () => readonly Signature[]
  getNonNullableType: () => Type
  getStringIndexType: () => Type | undefined
  getNumberIndexType: () => Type | undefined
  getIndexInfos: () => readonly IndexInfo[]
  getBaseTypes: () => readonly Type[] | undefined
  isUnionType(): this is UnionType
  isIntersectionType(): this is IntersectionType
  isTemplateLiteralType(): this is TemplateLiteralType
  isObjectType(): this is ObjectType
  /** Whether this is a built-in type such as `string`, `any` or `never`. */
  isIntrinsicType(): this is IntrinsicType
  /** Whether this stands for a type that could not be determined, such as an unresolved name. */
  isErrorType: () => boolean
  isLiteralType(): this is LiteralType
  isStringLiteralType(): this is StringLiteralType
  isNumberLiteralType(): this is NumberLiteralType
  isBigIntLiteralType(): this is BigIntLiteralType
  isBooleanLiteralType(): this is BooleanLiteralType
  isUniqueESSymbolType(): this is UniqueESSymbolType
  isTypeReference(): this is TypeReference
  /** Whether this is a tuple, such as `[string, number]`. */
  isTupleType(): this is TupleTypeReference
  /** Whether this is the generic type that tuples of one shape refer to. */
  isTupleTypeTarget(): this is TupleType
  isClassOrInterface(): this is InterfaceType
  isMappedType(): this is MappedType
  isTypeParameter(): this is TypeParameter
  /** Whether this is a `keyof T` that depends on a type parameter. */
  isIndexType(): this is IndexType
  isIndexedAccessType(): this is IndexedAccessType
  isConditionalType(): this is ConditionalType
  isSubstitutionType(): this is SubstitutionType
  /** Whether this is an intrinsic string type such as `Uppercase<T>`. */
  isStringMappingType(): this is StringMappingType
}

/** A built-in type such as `string`, `any` or `never`. */
export interface IntrinsicType extends Type {
  /** The name, which is `error` for a type that could not be determined. */
  readonly intrinsicName: string
}

/** A literal type, which is fresh where the literal itself is written, and regular elsewhere. */
export interface FreshableType extends Type {
  /** The fresh version, if TypeScript has needed it so far. */
  getFreshType(): FreshableType | undefined
  getRegularType(): FreshableType | undefined
}

export interface LiteralType extends FreshableType {
  readonly value: string | number | boolean | bigint
}

export interface StringLiteralType extends LiteralType {
  readonly value: string
}

export interface NumberLiteralType extends LiteralType {
  readonly value: number
}

export interface BigIntLiteralType extends LiteralType {
  readonly value: bigint
}

export interface BooleanLiteralType extends LiteralType {
  readonly value: boolean
}

export interface UnionOrIntersectionType extends Type {
  /**
   * The types this one is made of.
   * Before TypeScript 6.0, the members of a union can come in another order than in 7.1.
   */
  getTypes(): readonly Type[]
}

/**
 * A union type.
 *
 * @example
 * const members = type.isUnionType() ? type.getTypes() : [type]
 */
export interface UnionType extends UnionOrIntersectionType {
  /**
   * The type this union was written as, such as `keyof T`, when TypeScript keeps it.
   *
   * @throws {UnavailableError} On TypeScript 7.0, which does not tell.
   */
  getOrigin(): Type | undefined
}

export interface IntersectionType extends UnionOrIntersectionType {}

/** A template literal type, such as `` `on${T}` ``. */
export interface TemplateLiteralType extends Type {
  /** The text around the types, always one more than there are types. */
  readonly texts: readonly string[]
  getTypes(): readonly Type[]
}

/** The type of a `unique symbol`. */
export interface UniqueESSymbolType extends Type {
  /** The `escapedName` of a property that has this symbol as its key. */
  readonly escapedName: string
}

export interface ObjectType extends Type {
  /** What kind of object type this is. Flags for the internal use of a version can differ. */
  readonly objectFlags: ObjectFlags
}

/**
 * A mapped type, such as `{ [K in C as N]: T }`.
 *
 * Its methods throw an {@link UnavailableError} on TypeScript 7.0, which does not tell.
 */
export interface MappedType extends ObjectType {
  /** The `K` of `{ [K in C as N]: T }`. */
  getTypeParameter(): TypeParameter
  /** The `C` of `{ [K in C as N]: T }`. */
  getConstraintType(): Type
  /** The `N` of `{ [K in C as N]: T }`, if there is one. */
  getNameType(): Type | undefined
  /** The `T` of `{ [K in C as N]: T }`. */
  getTemplateType(): Type
}

/** A use of a generic type, such as `Map<string, number>`. */
export interface TypeReference extends ObjectType {
  /** The generic type itself, such as `Map<K, V>`. */
  getTarget(): GenericType
}

/** A class or interface, as declared. */
export interface InterfaceType extends TypeReference {
  /** The type parameters of the enclosing declarations, then its own. */
  getTypeParameters(): readonly TypeParameter[]
  getOuterTypeParameters(): readonly TypeParameter[]
  getLocalTypeParameters(): readonly TypeParameter[]
  /**
   * The type of `this` in the declaration, if it has one.
   *
   * @throws {UnavailableError} On TypeScript 7.0, which does not tell.
   */
  getThisType(): TypeParameter | undefined
}

/** What a type reference refers to: a generic class or interface, or a `TupleType`. */
export interface GenericType extends InterfaceType {}

/** A tuple, such as `[string, number]`. `checker.getTypeArguments` returns its element types. */
export interface TupleTypeReference extends TypeReference {
  getTarget(): TupleType
}

/** The shape that tuples have in common, apart from their element types. */
export interface TupleType extends GenericType {
  getTarget(): TupleType
  /** Whether each element is required, optional, a rest or variadic. */
  readonly elementFlags: readonly ElementFlags[]
  /** How many required or optional elements come before the first rest or variadic one. */
  readonly fixedLength: number
  readonly readonly: boolean
  /**
   * The declarations that name the elements.
   * TypeScript 7.0 never has them, and before 5.2 they are missing unless every element has a name.
   */
  readonly labeledElementDeclarations?:
    | readonly (NodeHandle<NamedTupleMember | ParameterDeclaration> | undefined)[]
    | undefined
}

export interface TypeParameter extends Type {
  /** Whether this is the type of `this` in a class, interface or tuple. */
  readonly isThisType?: boolean | undefined
  /** The `C` of `T extends C`. */
  getConstraint(): Type | undefined
  /**
   * The `D` of `T = D`.
   *
   * @throws {UnavailableError} On TypeScript 7.0, which does not tell.
   */
  getDefault(): Type | undefined
}

/** A `keyof T` that depends on a type parameter. */
export interface IndexType extends Type {
  /** The `T` of `keyof T`. */
  getTarget(): Type
}

/** An intrinsic string type that depends on a type parameter, such as `Uppercase<T>`. */
export interface StringMappingType extends Type {
  /** The `T` of `Uppercase<T>`. */
  getTarget(): Type
}

/** An indexed access that depends on a type parameter, such as `T[K]`. */
export interface IndexedAccessType extends Type {
  /** The `T` of `T[K]`. */
  getObjectType(): Type
  /** The `K` of `T[K]`. */
  getIndexType(): Type
}

/** A conditional type that depends on a type parameter, such as `T extends U ? X : Y`. */
export interface ConditionalType extends Type {
  /**
   * The type as declared, before any type arguments were filled in.
   *
   * @throws {UnavailableError} On TypeScript 7.0, which does not tell.
   */
  getRoot(): ConditionalTypeRoot
  /** The `T` of `T extends U ? X : Y`. */
  getCheckType(): Type
  /** The `U` of `T extends U ? X : Y`. */
  getExtendsType(): Type
  /** The `X` of `T extends U ? X : Y`. */
  getTrueType(): Type
  /** The `Y` of `T extends U ? X : Y`. */
  getFalseType(): Type
}

/** A conditional type as declared, which all of its instantiations share. */
export type ConditionalTypeRoot = {
  readonly node: NodeHandle<ConditionalTypeNode>
  readonly checkType: Type
  readonly extendsType: Type
  /** Whether a union is checked one member at a time. */
  readonly isDistributive: boolean
  /** The type parameters that `infer` declares. */
  readonly inferTypeParameters: readonly TypeParameter[]
  readonly outerTypeParameters: readonly TypeParameter[]
  /** The type alias this is the whole body of, if any. */
  readonly alias: TypeAlias | undefined
}

export type TypeAlias = {
  readonly symbol: Symbol
  readonly typeArguments: readonly Type[]
}

/** A type parameter in the true branch of a conditional type, which is known to meet its condition. */
export interface SubstitutionType extends Type {
  getBaseType(): Type
  /** What the condition says about the type. */
  getConstraint(): Type
}

export type Signature = {
  readonly id: number
  readonly declaration: NodeHandle<Declaration> | undefined
  readonly hasRestParameter: boolean
  /** Whether this is called with `new`. */
  readonly isConstruct: boolean
  readonly isAbstract: boolean
  getTypeParameters: () => readonly Type[]
  getParameters: () => readonly Symbol[]
  getThisParameter: () => Symbol | undefined
  getReturnType: () => Type
  /** The generic signature this one was made from, with type arguments filled in. */
  getTarget: () => Signature | undefined
  /**
   * The type arguments of a resolved call, or none if the signature is not generic.
   *
   * @throws {UnavailableError} Where `checker.getTypeArgumentsForResolvedSignature` is unavailable.
   */
  getTypeArguments: () => readonly Type[]
  /**
   * The type of the parameter at a position, counting into a rest parameter.
   *
   * @throws {UnavailableError} On TypeScript 7.0, for a parameter of type `keyof this`.
   */
  getTypeParameterAtPosition: (position: number) => Type
}

export type IndexInfo = {
  readonly keyType: Type
  readonly valueType: Type
  readonly isReadonly: boolean
  readonly declaration?: NodeHandle<IndexSignatureDeclaration> | undefined
}

export type TypePredicate = {
  readonly kind: TypePredicateKind
  readonly parameterName: string | undefined
  readonly parameterIndex: number | undefined
  readonly type: Type | undefined
}

/**
 * The type checker of a program, with the method names and results of TypeScript 7.1's
 * `Checker`. Get it from `program.getProject().checker`.
 *
 * A method the installed TypeScript cannot answer throws an `UnavailableError`;
 * `api.bridge.capability('checker.<method>')` tells which ones beforehand.
 *
 * @example
 * const checker = program.getProject().checker
 * const type = checker.getTypeAtLocation(node)
 * checker.typeToString(type) // 'Box<number>'
 */
export type Checker = {
  getSymbolAtLocation: (node: Node) => Symbol | undefined
  /**
   * The symbol that a declaration declares, or undefined for a node that declares none.
   *
   * @throws {UnavailableError} On TypeScript 7.0, for the few declarations whose symbol it does not reveal, such as an object literal of nothing but spreads of `any` or of a generic type.
   */
  getSymbolOfNode: (node: Node) => Symbol | undefined
  /** Like {@link Checker.getSymbolOfNode}, for a node that is known to be a declaration. */
  getSymbolOfDeclaration: (node: Declaration) => Symbol
  /** The symbol of a module, or undefined for a script. */
  getSymbolOfSourceFile: {
    (file: DocumentIdentifier): Symbol | undefined
    (files: readonly DocumentIdentifier[]): readonly (Symbol | undefined)[]
  }
  /** The symbol of the name that touches a position, counted in UTF-16 code units. */
  getSymbolAtPosition: {
    (file: DocumentIdentifier, position: number): Symbol | undefined
    (file: DocumentIdentifier, positions: readonly number[]): readonly (Symbol | undefined)[]
  }
  /** The identifiers in a file that refer to a symbol, including its declarations. */
  getReferencesToSymbolInFile: (
    file: DocumentIdentifier,
    symbol: Symbol,
  ) => readonly NodeHandle<Node>[]
  getTypeAtLocation: (node: Node) => Type
  /** The type of the name or token that touches a position, counted in UTF-16 code units. */
  getTypeAtPosition: {
    (file: DocumentIdentifier, position: number): Type | undefined
    (file: DocumentIdentifier, positions: readonly number[]): readonly (Type | undefined)[]
  }
  getTypeOfSymbol: (symbol: Symbol) => Type
  getTypeOfSymbolAtLocation: (symbol: Symbol, location: Node) => Type
  /**
   * The type of a symbol, without the `undefined` that stands for a missing optional property under `exactOptionalPropertyTypes`.
   *
   * @throws {UnavailableError} On TypeScript 7.0, for a property that has two or more types left.
   */
  getNonMissingTypeOfSymbol: (symbol: Symbol) => Type
  getDeclaredTypeOfSymbol: (symbol: Symbol) => Type
  getTypeFromTypeNode: (node: TypeNode) => Type
  getContextualType: (node: Expression) => Type | undefined
  getContextualTypeForArgumentAtIndex: (
    node: CallLikeExpression,
    argIndex: number,
  ) => Type | undefined
  getTypeOfAssignmentPattern: (
    node: ObjectLiteralExpression | ArrayLiteralExpression,
  ) => Type | undefined
  getShorthandAssignmentValueSymbol: (node: Node) => Symbol | undefined
  /** The two symbols of a constructor parameter that declares a property, such as `private name: string`. */
  getSymbolsOfParameterPropertyDeclaration: (node: ParameterDeclaration) => {
    parameter: Symbol
    property: Symbol
  }
  /** The value that the text of an identifier refers to where it is written. */
  getResolvedSymbol: (node: Identifier) => Symbol | undefined
  /** The modules declared by name, such as `declare module "name"`. Unavailable on TypeScript 7.0. */
  getAmbientModules: () => readonly Symbol[]
  getExportSpecifierLocalTargetSymbol: (node: Node) => Symbol | undefined
  getPropertySymbolOfDestructuringAssignment: (location: Identifier) => Symbol | undefined
  getJsxIntrinsicTagNamesAt: (location: Node) => readonly Symbol[]
  getAliasedSymbol: (symbol: Symbol) => Symbol
  getImmediateAliasedSymbol: (symbol: Symbol) => Symbol | undefined
  getExportSymbolOfSymbol: (symbol: Symbol) => Symbol
  /**
   * The symbol of the generic declaration, for a member of an instantiated type such as `Box<string>`.
   *
   * @throws {UnavailableError} On TypeScript 7.0, for such a member of an anonymous type.
   */
  getTargetSymbol: (symbol: Symbol) => Symbol
  /**
   * The flags of the symbol and, for an alias, of everything it stands for.
   *
   * @param excludeTypeOnlyMeanings - Whether to stop at an alias that is only a type, such as one from `import type`.
   * @throws {UnavailableError} On TypeScript 7.0, for an alias with `excludeTypeOnlyMeanings`.
   */
  getSymbolFlags: (symbol: Symbol, excludeTypeOnlyMeanings?: boolean) => SymbolFlags
  getExportsOfModule: (symbol: Symbol) => readonly Symbol[]
  getMemberInModuleExports: (symbol: Symbol, name: string) => Symbol | undefined
  /**
   * The declared symbols that a property of a union, spread, mapped or instantiated type comes from.
   *
   * @throws {UnavailableError} On TypeScript 7.0, for a property of a union or intersection type, and for one without a declaration that comes from another.
   */
  getRootSymbols: (symbol: Symbol) => readonly Symbol[]
  getMergedSymbol: (symbol: Symbol) => Symbol
  getParentOfSymbol: (symbol: Symbol) => Symbol | undefined
  getFullyQualifiedName: (symbol: Symbol) => string
  getSymbolsInScope: (location: Node, meaning: SymbolFlags) => readonly Symbol[]
  resolveName: (
    name: string,
    meaning: SymbolFlags,
    location?: Node,
    excludeGlobals?: boolean,
  ) => Symbol | undefined
  getPropertiesOfType: (type: Type) => readonly Symbol[]
  getPropertyOfType: (type: Type, name: string) => Symbol | undefined
  getPrivateIdentifierPropertyOfType: (
    type: Type,
    name: string,
    location: Node,
  ) => Symbol | undefined
  getTypeOfPropertyOfType: (type: Type, propertyName: string) => Type | undefined
  getIndexInfosOfType: (type: Type) => readonly IndexInfo[]
  getIndexInfoOfType: (type: Type, kind: IndexKind) => IndexInfo | undefined
  getIndexTypeOfType: (type: Type, kind: IndexKind) => Type | undefined
  getSignaturesOfType: (type: Type, kind: SignatureKind) => readonly Signature[]
  getResolvedSignature: (node: CallLikeExpression) => Signature
  getSignatureFromDeclaration: (node: Node) => Signature
  getReturnTypeOfSignature: (signature: Signature) => Type
  getParameterType: (signature: Signature, index: number) => Type
  getTypeArgumentsForResolvedSignature: (signature: Signature) => readonly Type[]
  getTypePredicateOfSignature: (signature: Signature) => TypePredicate | undefined
  /** The element type of the rest parameter, or `any` without one. */
  getRestTypeOfSignature: (signature: Signature) => Type
  /** Whether this is what `getResolvedSignature` returns for a call that cannot be resolved. */
  isUnknownSignature: (signature: Signature) => boolean
  getBaseTypes: (type: Type) => readonly Type[]
  getApparentType: (type: Type) => Type
  /** The same as `type.getReducedType()`. */
  getReducedType: (type: Type) => Type
  getConstraintOfTypeParameter: (type: TypeParameter) => Type | undefined
  /** Unavailable on TypeScript 7.0. */
  getDefaultFromTypeParameter: (type: TypeParameter) => Type | undefined
  getBaseTypeOfLiteralType: (type: Type) => Type
  getNonNullableType: (type: Type) => Type
  getNullableType: (type: Type, flags: TypeFlags) => Type
  getWidenedType: (type: Type) => Type
  /**
   * The type that `await` gives for a value of the type, or undefined if awaiting it is an error.
   *
   * @throws {UnavailableError} On TypeScript 7.0, where the answer is a new type, such as `Awaited<T>` or a union of what the members of a union resolve to.
   */
  getAwaitedType: (type: Type) => Type | undefined
  getBaseConstraintOfType: (type: Type) => Type | undefined
  getTypeArguments: (type: Type) => readonly Type[]
  isTypeAssignableTo: (source: Type, target: Type) => boolean
  isArrayType: (type: Type) => boolean
  isTupleType: (type: Type) => boolean
  /** Whether this is the generic type that tuples of one shape refer to. */
  isTupleTypeTarget: (type: Type) => boolean
  isArrayLikeType: (type: Type) => boolean
  isOptionalParameter: (node: ParameterDeclaration) => boolean
  /**
   * Whether code at the node may access the property.
   *
   * @throws {UnavailableError} On TypeScript 7.0, for a protected property in a function whose `this` only the context gives a type.
   */
  isValidPropertyAccess: (
    node: PropertyAccessExpression | QualifiedName | ImportTypeNode,
    propertyName: string,
  ) => boolean
  isImplementationOfOverload: (node: Node) => boolean
  /** Whether the type of an expression depends on its context, as that of a function with untyped parameters does. */
  isContextSensitive: (node: Node) => boolean
  isUnknownSymbol: (symbol: Symbol) => boolean
  isUndefinedSymbol: (symbol: Symbol) => boolean
  isArgumentsSymbol: (symbol: Symbol) => boolean
  /** Whether this cannot be assigned to: a `readonly` property, a `const`, an enum member or an accessor without a setter. */
  isReadonlySymbol: (symbol: Symbol) => boolean
  getConstantValue: (node: Node) => string | number | undefined
  getDocumentationCommentOfSymbol: (symbol: Symbol) => string
  /**
   * The JSDoc tags of the declarations of a symbol.
   *
   * Before TypeScript 7, the JSDoc parser of that version decides which tags there are, and the separator between the target and the text of a link may differ from the source.
   */
  getJsDocTagsOfSymbol: (symbol: Symbol) => readonly JSDocTagInfo[]
  getAnyType: () => Type
  getStringType: () => Type
  getNumberType: () => Type
  getBooleanType: () => Type
  getVoidType: () => Type
  getUndefinedType: () => Type
  getNullType: () => Type
  getNeverType: () => Type
  getUnknownType: () => Type
  getBigIntType: () => Type
  getESSymbolType: () => Type
  /**
   * The type `object`.
   *
   * @throws {UnavailableError} On TypeScript 7.0, for a program without the standard library.
   */
  getNonPrimitiveType: () => Type
  getTrueType: () => Type
  getFalseType: () => Type
  getStringLiteralType: (value: string) => Type
  getNumberLiteralType: (value: number) => Type
  getBigIntLiteralType: (value: bigint) => Type
  typeToString: (type: Type, enclosingDeclaration?: Node, flags?: TypeFormatFlags) => string
  /**
   * The name of the symbol, as code at `enclosingDeclaration` has to write it if that is given.
   *
   * @throws {UnavailableError} On TypeScript 7.0, for a member of a global interface such as `PropertyDescriptor` with an `enclosingDeclaration` and the meaning `SymbolFlags.Value`.
   */
  symbolToString: (
    symbol: Symbol,
    enclosingDeclaration?: Node,
    meaning?: SymbolFlags,
    flags?: SymbolFormatFlags,
  ) => string
  signatureToString: (
    signature: Signature,
    enclosingDeclaration?: Node,
    flags?: TypeFormatFlags,
  ) => string
  typePredicateToString: (
    predicate: TypePredicate,
    enclosingDeclaration?: Node,
    flags?: TypeFormatFlags,
  ) => string
  /** Writes the type as syntax. The nodes this and the methods below build belong to no file: their positions are -1 and they have no text. */
  typeToTypeNode: (
    type: Type,
    enclosingDeclaration?: Node,
    flags?: NodeBuilderFlags,
  ) => TypeNode | undefined
  /** Writes the signature as a declaration of the given kind, such as `SyntaxKind.MethodSignature`. */
  signatureToSignatureDeclaration: (
    signature: Signature,
    kind: SyntaxKind,
    enclosingDeclaration?: Node,
    flags?: NodeBuilderFlags,
  ) => Node | undefined
  /**
   * The name of the symbol as syntax, qualified as code at `enclosingDeclaration` has to write it if that is given.
   *
   * @throws {UnavailableError} On TypeScript 7.0, under the same condition as `symbolToString`.
   */
  symbolToEntityName: (
    symbol: Symbol,
    meaning: SymbolFlags,
    enclosingDeclaration?: Node,
    flags?: NodeBuilderFlags,
  ) => EntityName | undefined
  /**
   * Like `symbolToEntityName`, but as an expression, such as `Color['Light Blue']`.
   *
   * @throws {UnavailableError} On TypeScript 7.0, under the same condition as `symbolToString`.
   */
  symbolToExpression: (
    symbol: Symbol,
    meaning: SymbolFlags,
    enclosingDeclaration?: Node,
    flags?: NodeBuilderFlags,
  ) => Expression | undefined
  /** @throws {UnavailableError} On TypeScript 7.0, for a parameter without a declaration. */
  symbolToParameterDeclaration: (
    symbol: Symbol,
    enclosingDeclaration?: Node,
    flags?: NodeBuilderFlags,
  ) => ParameterDeclaration | undefined
  /** The type parameters of a class, an interface, a type alias or a function, and `undefined` if there are none. */
  symbolToTypeParameterDeclarations: (
    symbol: Symbol,
    enclosingDeclaration?: Node,
    flags?: NodeBuilderFlags,
  ) => readonly TypeParameterDeclaration[] | undefined
  typeParameterToDeclaration: (
    parameter: TypeParameter,
    enclosingDeclaration?: Node,
    flags?: NodeBuilderFlags,
  ) => TypeParameterDeclaration | undefined
  indexInfoToIndexSignatureDeclaration: (
    info: IndexInfo,
    enclosingDeclaration?: Node,
    flags?: NodeBuilderFlags,
  ) => IndexSignatureDeclaration | undefined
}

export type CheckerMethod = keyof Checker

/** A program with its checker, like TypeScript 7.1's `Project`. */
export type Project = {
  readonly program: Program
  readonly checker: Checker
  /** Always `undefined` for programs from `createProgram`, as in TypeScript 7.1. */
  readonly configFileName: string | undefined
  readonly currentDirectory: string
}

/** Thrown when the installed TypeScript cannot provide a feature, such as a checker method. */
export class UnavailableError extends Error {
  readonly feature: string

  constructor(feature: string, version: string) {
    super(`TypeScript ${version} cannot provide ${feature}.`)
    this.name = 'UnavailableError'
    this.feature = feature
  }
}
