import type { ForeignAst, ForeignNode } from '../ast/createForeignAst'
import { createEnumTranslator, createFlagTranslator } from '../ast/enumTranslator'
import { toDetachedTree } from '../ast/toDetachedTree'
import type { Capability } from '../capability'
import type {
  Checker,
  CheckerMethod,
  Symbol as CheckerSymbol,
  ConditionalTypeRoot,
  IndexInfo,
  NodeHandle,
  Signature,
  Type,
  TypePredicate,
} from '../checker'
import { lazy } from '../lazy'
import type { DocumentIdentifier } from '../program'
import type {
  Declaration,
  Identifier,
  Node,
  TypeParameterDeclaration,
} from '../typescript71/dist/ast/ast.js'
import {
  createStringLiteral,
  updateImportTypeNode,
  updateLiteralTypeNode,
} from '../typescript71/dist/ast/factory.generated.js'
import {
  isExportAssignment,
  isExportSpecifier,
  isIdentifier,
  isImportTypeNode,
  isLiteralTypeNode,
  isShorthandPropertyAssignment,
  isStringLiteral,
} from '../typescript71/dist/ast/index.js'
import { visitEachChild } from '../typescript71/dist/ast/visitor.js'
import { CheckFlags } from '../typescript71/enums/checkFlags.js'
import { ElementFlags } from '../typescript71/enums/elementFlags.js'
import { IndexKind } from '../typescript71/enums/indexKind.js'
import { ModifierFlags } from '../typescript71/enums/modifierFlags.js'
import { NodeBuilderFlags } from '../typescript71/enums/nodeBuilderFlags.js'
import { ObjectFlags } from '../typescript71/enums/objectFlags.js'
import { SymbolFlags } from '../typescript71/enums/symbolFlags.js'
import { SymbolFormatFlags } from '../typescript71/enums/symbolFormatFlags.js'
import { SyntaxKind } from '../typescript71/enums/syntaxKind.js'
import { TokenFlags } from '../typescript71/enums/tokenFlags.js'
import { TypeFlags } from '../typescript71/enums/typeFlags.js'
import { TypeFormatFlags } from '../typescript71/enums/typeFormatFlags.js'
import { TypePredicateKind } from '../typescript71/enums/typePredicateKind.js'
import { aliasedFlags } from './aliasedFlags'
import { createCheckerMethods } from './createCheckerMethods'
import { createMethodLookup } from './createMethodLookup'
import { createTypeSource } from './createTypeSource'
import { createTypeTests, type TypeTests } from './createTypeTests'
import { createWrapperPairs, type WrapperPairs } from './createWrapperPairs'
import { commentToString, type DisplayPart, tagTextToString } from './displayParts'
import { functionTypeParametersOf } from './functionTypeParametersOf'
import { hiddenTupleParameters } from './hiddenTupleParameters'
import { isNamelessIn71 } from './isNamelessIn71'
import { isReadonlySymbol } from './isReadonlySymbol'
import { isUnknownSignature } from './isUnknownSignature'
import { atOneOrMany, oneOrMany } from './oneOrMany'
import { positionsOf } from './positionsOf'
import { touchingNode } from './touchingNode'
import { typeLocationOf } from './typeLocationOf'

type EnumObject = Readonly<Record<string, string | number>>

type ClassicNode = ForeignNode & {
  getSourceFile: () => { fileName: string }
  /** What the node declares, before merging and late binding. */
  symbol?: ClassicSymbol
  name?: ClassicNode
}

export type ClassicCheckerSourceFile = ClassicNode & {
  readonly text: string
  readonly endOfFileToken: ClassicNode
}

export type ClassicSymbol = {
  name: string
  escapedName: string
  flags: number
  declarations?: readonly ClassicNode[]
  valueDeclaration?: ClassicNode
  parent?: ClassicSymbol
  members?: ReadonlyMap<string, ClassicSymbol>
  exports?: ReadonlyMap<string, ClassicSymbol>
  /** What a member of an instantiated type was made from, which 5.0 moved to `links`. */
  target?: ClassicSymbol
  links?: { target?: ClassicSymbol }
  getDocumentationComment: (checker: unknown) => readonly DisplayPart[]
}

export type ClassicType = {
  id: number
  flags: number
  objectFlags?: number
  aliasSymbol?: ClassicSymbol
  aliasTypeArguments?: readonly ClassicType[]
  getSymbol: () => ClassicSymbol | undefined
  getProperties: () => readonly ClassicSymbol[]
  getApparentProperties: () => readonly ClassicSymbol[]
  getProperty: (name: string) => ClassicSymbol | undefined
  getCallSignatures: () => readonly ClassicSignature[]
  getConstructSignatures: () => readonly ClassicSignature[]
  getNonNullableType: () => ClassicType
  getStringIndexType: () => ClassicType | undefined
  getNumberIndexType: () => ClassicType | undefined
  getBaseTypes: () => readonly ClassicType[] | undefined
  intrinsicName?: string
  value?: string | number | { negative: boolean; base10Value: string }
  freshType?: ClassicType
  regularType?: ClassicType
  objectType?: ClassicType
  indexType?: ClassicType
  checkType?: ClassicType
  extendsType?: ClassicType
  resolvedTrueType?: ClassicType
  resolvedFalseType?: ClassicType
  baseType?: ClassicType
  resolvedReducedType?: ClassicType
  root?: ClassicConditionalRoot
  typeParameter?: ClassicType
  nameType?: ClassicType
  templateType?: ClassicType
  escapedName?: string
  target?: ClassicType
  /** The `T` of `keyof T` and `Uppercase<T>`. */
  type?: ClassicType
  typeParameters?: readonly ClassicType[]
  outerTypeParameters?: readonly ClassicType[]
  localTypeParameters?: readonly ClassicType[]
  thisType?: ClassicType
  isThisType?: boolean
  constraint?: ClassicType
  elementFlags?: readonly number[]
  fixedLength?: number
  readonly?: boolean
  labeledElementDeclarations?: readonly (ClassicNode | undefined)[]
  getDefault: () => ClassicType | undefined
  types?: readonly ClassicType[]
  origin?: ClassicType
  texts?: readonly string[]
  isClassOrInterface: () => boolean
}

type ClassicConditionalRoot = {
  node: ClassicNode
  checkType: ClassicType
  extendsType: ClassicType
  isDistributive: boolean
  inferTypeParameters?: readonly ClassicType[]
  outerTypeParameters?: readonly ClassicType[]
  aliasSymbol?: ClassicSymbol
  aliasTypeArguments?: readonly ClassicType[]
}

export type ClassicSignature = {
  flags: number
  declaration?: ClassicNode
  thisParameter?: ClassicSymbol
  getTypeParameters: () => readonly ClassicType[] | undefined
  getParameters: () => readonly ClassicSymbol[]
  getReturnType: () => ClassicType
  target?: ClassicSignature
  getTypeParameterAtPosition: (position: number) => ClassicType
}

type ClassicIndexInfo = {
  keyType: ClassicType
  type: ClassicType
  isReadonly: boolean
  declaration?: ClassicNode
}

type ClassicTypePredicate = {
  kind: number
  parameterName?: string
  parameterIndex?: number
  type?: ClassicType
}

export type ClassicTypeChecker = Readonly<Record<string, unknown>>

/** Methods of 7.1's checker for types that every version has, but only 5.1 and later give away. */
type AddedTypeMethod =
  | 'getUnknownType'
  | 'getBigIntType'
  | 'getNonPrimitiveType'
  | 'getStringLiteralType'
  | 'getNumberLiteralType'
  | 'getBigIntLiteralType'

/** The members of the classic `typescript` module that checker translation uses. */
export type ClassicCheckerTypeScript = {
  version: string
  SyntaxKind: EnumObject
  SymbolFlags: EnumObject
  TypeFlags: EnumObject
  ObjectFlags: EnumObject
  ElementFlags: EnumObject
  NodeBuilderFlags: EnumObject
  SignatureFlags: EnumObject
  TypeFormatFlags: EnumObject
  SymbolFormatFlags: EnumObject
  TypePredicateKind: EnumObject
  CheckFlags: EnumObject
  getCheckFlags: (symbol: ClassicSymbol) => number
  ModifierFlags: EnumObject
  getDeclarationModifierFlagsFromSymbol: (symbol: ClassicSymbol) => number
  getTouchingPropertyName: (sourceFile: ClassicCheckerSourceFile, position: number) => ClassicNode
  createSourceFile: (
    fileName: string,
    text: string,
    languageVersion: number,
    setParentNodes: boolean,
  ) => ForeignNode
  skipTrivia: (
    text: string,
    position: number,
    stopAfterLineBreak: boolean,
    stopAtComments: boolean,
  ) => number
  createTextWriter: (newLine: string) => object
  getJSDocTags: (node: ClassicNode) => readonly ClassicNode[]
  getJSDocParameterTags: (node: ClassicNode) => readonly ClassicNode[]
  getJSDocTypeParameterTags: (node: ClassicNode) => readonly ClassicNode[]
  JsDoc: {
    getJsDocTagsFromDeclarations: (
      declarations: readonly ClassicNode[],
      checker: unknown,
    ) => readonly { name: string; text?: readonly DisplayPart[] }[]
  }
}

/**
 * Presents a classic `TypeChecker` with TypeScript 7.1's checker shape. Symbols, types and
 * signatures are wrapped once each, so identity holds as in 7.1, and their flags are
 * translated by name. Nodes go through the AST wrapper in both directions.
 */
export const createClassicChecker = (
  ts: ClassicCheckerTypeScript,
  checker: ClassicTypeChecker,
  ast: ForeignAst,
  sourceFileOf: (file: DocumentIdentifier) => ClassicCheckerSourceFile,
  ensureAlive: () => void = () => {},
) => {
  const symbolFlagsOf = createFlagTranslator(ts.SymbolFlags, SymbolFlags)
  const toClassicSymbolFlags = createFlagTranslator(SymbolFlags, ts.SymbolFlags)
  const typeFlagsOf = createFlagTranslator(ts.TypeFlags, TypeFlags)
  const objectFlagsOf = createFlagTranslator(ts.ObjectFlags, ObjectFlags)
  const elementFlagsOf = createFlagTranslator(ts.ElementFlags, ElementFlags)
  const typePredicateKindOf = createEnumTranslator(
    ts.TypePredicateKind,
    TypePredicateKind,
    TypePredicateKind.Identifier,
  )
  const writeOutAlias = ts.NodeBuilderFlags.InTypeAlias as number
  const hasRestParameter = ts.SignatureFlags.HasRestParameter as number
  const neverIntersection = ts.ObjectFlags.IsNeverIntersection as number
  const modifierFlagsOf = createFlagTranslator(ts.ModifierFlags, ModifierFlags)
  const checkFlagsOf = createFlagTranslator(ts.CheckFlags, CheckFlags)
  const abstractSignature = ts.SignatureFlags.Abstract as number

  const classic = createMethodLookup(checker, ts.version)

  const nextId = (() => {
    let id = 0
    return () => {
      id += 1
      return id
    }
  })()

  const handles = new WeakMap<ClassicNode, NodeHandle<Declaration>>()
  const handleOf = (node: ClassicNode) => {
    const cached = handles.get(node)
    if (cached !== undefined) return cached
    const resolved = ast.wrap(node) as Declaration
    const handle: NodeHandle<Declaration> = {
      kind: resolved.kind,
      path: node.getSourceFile().fileName,
      resolve: () => {
        ensureAlive()
        return resolved
      },
    }
    handles.set(node, handle)
    return handle
  }

  const tableOf = (table: ReadonlyMap<string, ClassicSymbol> | undefined) =>
    new Map(
      [...(table ?? new Map<string, ClassicSymbol>())].map(([name, s]) => [name, toSymbol(s)]),
    )

  const symbols: WrapperPairs<ClassicSymbol, CheckerSymbol> = createWrapperPairs(
    'symbol',
    (symbol) => ({
      id: nextId(),
      name: symbol.name,
      escapedName: symbol.escapedName,
      flags: symbolFlagsOf(symbol.flags),
      get declarations() {
        return (symbol.declarations ?? []).map(handleOf)
      },
      get valueDeclaration() {
        return symbol.valueDeclaration === undefined ? undefined : handleOf(symbol.valueDeclaration)
      },
      getParent: () => (symbol.parent === undefined ? undefined : toSymbol(symbol.parent)),
      getMembers: () => tableOf(symbol.members),
      getExports: () => tableOf(symbol.exports),
      getExportSymbol: () => toSymbol(classic('getExportSymbolOfSymbol')(symbol) as ClassicSymbol),
      getJsDocTags: (given) => given.getJsDocTagsOfSymbol(toSymbol(symbol)),
      getDocumentationComment: (given) => given.getDocumentationCommentOfSymbol(toSymbol(symbol)),
    }),
    ensureAlive,
  )
  const toSymbol = symbols.wrap
  const toOptionalSymbol = (symbol: unknown) =>
    symbol === undefined ? undefined : toSymbol(symbol as ClassicSymbol)

  const constraintOf = (typeParameter: ClassicType) => {
    // Asking for the base constraint also makes TypeScript fill in `constraint`.
    const base = classic('getBaseConstraintOfType')(typeParameter)
    const { constraint } = typeParameter
    // Without a constraint, that is an internal object type.
    // A real object type would be its own base constraint.
    const isPlaceholder =
      base === undefined &&
      constraint !== undefined &&
      (typeFlagsOf(constraint.flags) & TypeFlags.Object) !== 0
    return isPlaceholder ? undefined : toOptionalType(constraint)
  }

  const literalValueOf = ({ value, intrinsicName }: ClassicType) => {
    if (value === undefined) return intrinsicName === 'true'
    if (typeof value !== 'object') return value
    const magnitude = BigInt(value.base10Value)
    return value.negative ? -magnitude : magnitude
  }

  const branchOf = (type: ClassicType, branch: 'resolvedTrueType' | 'resolvedFalseType') => {
    // Only writing the type out makes TypeScript fill in both branches.
    if (type[branch] === undefined) classic('typeToTypeNode')(type, undefined, writeOutAlias)
    return toType(type[branch] as ClassicType)
  }

  const reducedTypeOf = (type: ClassicType) => {
    const isUnion = (typeFlagsOf(type.flags) & TypeFlags.Union) !== 0
    const isIntersection = (typeFlagsOf(type.flags) & TypeFlags.Intersection) !== 0
    // TypeScript reduces a type to look up a property, and keeps the result on the type.
    if (isUnion || isIntersection) type.getProperty('')
    if (isUnion) return type.resolvedReducedType ?? type
    const isNever = isIntersection && ((type.objectFlags ?? 0) & neverIntersection) !== 0
    return isNever ? (classic('getNeverType')() as ClassicType) : type
  }

  const mappedMembersOf = (type: ClassicType) => {
    // TypeScript works out all parts of a mapped type only when it writes it out as a mapped type,
    // which it does for one that contains an error.
    // The object in front of the type claims that and collects the parts, so the type itself is left alone.
    const written = lazy(() => {
      const front = Object.create(type, { containsError: { value: true } }) as ClassicType
      classic('typeToTypeNode')(front, undefined, writeOutAlias)
      return front
    })
    return {
      getTypeParameter: () => toOptionalType(written().typeParameter),
      getConstraintType: () => constraintOf(written().typeParameter as ClassicType),
      getNameType: () => toOptionalType(written().nameType),
      getTemplateType: () => toOptionalType(written().templateType),
    }
  }

  const conditionalRoots = new WeakMap<ClassicConditionalRoot, ConditionalTypeRoot>()
  const conditionalRootOf = (root: ClassicConditionalRoot) => {
    const cached = conditionalRoots.get(root)
    if (cached !== undefined) return cached
    const wrapped = {
      node: handleOf(root.node),
      checkType: toType(root.checkType),
      extendsType: toType(root.extendsType),
      isDistributive: root.isDistributive,
      inferTypeParameters: (root.inferTypeParameters ?? []).map(toType),
      outerTypeParameters: (root.outerTypeParameters ?? []).map(toType),
      alias: root.aliasSymbol && {
        symbol: toSymbol(root.aliasSymbol),
        typeArguments: (root.aliasTypeArguments ?? []).map(toType),
      },
    } as unknown as ConditionalTypeRoot
    conditionalRoots.set(root, wrapped)
    return wrapped
  }

  const kindSpecificMembersOf = (type: ClassicType, tests: TypeTests) => ({
    getTypes: () => type.types?.map(toType),
    ...(tests.isIntrinsicType() && { intrinsicName: type.intrinsicName }),
    ...(tests.isLiteralType() && {
      value: literalValueOf(type),
      getFreshType: () => toOptionalType(type.freshType),
      getRegularType: () => toOptionalType(type.regularType),
    }),
    ...(tests.isIndexedAccessType() && {
      getObjectType: () => toOptionalType(type.objectType),
      getIndexType: () => toOptionalType(type.indexType),
    }),
    ...(tests.isUniqueESSymbolType() && { escapedName: type.escapedName }),
    ...(tests.isObjectType() && { objectFlags: objectFlagsOf(type.objectFlags ?? 0) }),
    ...(tests.isMappedType() && mappedMembersOf(type)),
    ...(tests.isConditionalType() && {
      getRoot: () => conditionalRootOf(type.root as ClassicConditionalRoot),
      getCheckType: () => toOptionalType(type.checkType),
      getExtendsType: () => toOptionalType(type.extendsType),
      getTrueType: () => branchOf(type, 'resolvedTrueType'),
      getFalseType: () => branchOf(type, 'resolvedFalseType'),
    }),
    ...(tests.isSubstitutionType() && {
      getBaseType: () => toOptionalType(type.baseType),
      getConstraint: () => toOptionalType(type.constraint),
    }),
    ...(tests.isUnionType() && { getOrigin: () => toOptionalType(type.origin) }),
    ...(tests.isTemplateLiteralType() && { texts: type.texts }),
    ...(tests.isTypeReference() && { getTarget: () => toOptionalType(type.target) }),
    ...((tests.isIndexType() || tests.isStringMappingType()) && {
      getTarget: () => toOptionalType(type.type),
    }),
    ...(tests.isClassOrInterface() && {
      getTypeParameters: () => (type.typeParameters ?? []).map(toType),
      getOuterTypeParameters: () => (type.outerTypeParameters ?? []).map(toType),
      getLocalTypeParameters: () => (type.localTypeParameters ?? []).map(toType),
      getThisType: () => toOptionalType(type.thisType),
    }),
    ...(tests.isTupleTypeTarget() && {
      elementFlags: type.elementFlags?.map(elementFlagsOf),
      fixedLength: type.fixedLength,
      readonly: type.readonly,
      labeledElementDeclarations: type.labeledElementDeclarations?.some(Boolean)
        ? type.labeledElementDeclarations.map((node) => node && handleOf(node))
        : undefined,
      ...hiddenTupleParameters,
    }),
    ...(tests.isTypeParameter() && {
      isThisType: type.isThisType ?? false,
      getConstraint: () => constraintOf(type),
      getDefault: () => toOptionalType(type.getDefault()),
    }),
  })

  const types: WrapperPairs<ClassicType, Type> = createWrapperPairs(
    'type',
    (type) => {
      const flags = typeFlagsOf(type.flags)
      const tests = createTypeTests({
        flags,
        objectFlags: objectFlagsOf(type.objectFlags ?? 0),
        isErrorType: () => type.intrinsicName === 'error',
        isTupleType: () => classic('isTupleType')(type) as boolean,
      })
      return {
        id: type.id,
        flags,
        getSymbol: () => toOptionalSymbol(type.getSymbol()),
        getAliasSymbol: () => toOptionalSymbol(type.aliasSymbol),
        getAliasTypeArguments: () => (type.aliasTypeArguments ?? []).map(toType),
        getProperties: () => type.getProperties().map(toSymbol),
        getProperty: (propertyName) => toOptionalSymbol(type.getProperty(propertyName)),
        getApparentProperties: () => type.getApparentProperties().map(toSymbol),
        getReducedType: () => toType(reducedTypeOf(type)),
        getApparentType: () => toType(classic('getApparentType')(type) as ClassicType),
        getCallSignatures: () => type.getCallSignatures().map(toSignature),
        getConstructSignatures: () => type.getConstructSignatures().map(toSignature),
        getNonNullableType: () => toType(type.getNonNullableType()),
        getStringIndexType: () => toOptionalType(type.getStringIndexType()),
        getNumberIndexType: () => toOptionalType(type.getNumberIndexType()),
        getIndexInfos: () =>
          (classic('getIndexInfosOfType')(type) as readonly ClassicIndexInfo[]).map(toIndexInfo),
        getBaseTypes: () => type.getBaseTypes()?.map(toType),
        ...tests,
        ...kindSpecificMembersOf(type, tests),
      }
    },
    ensureAlive,
  )
  const toType = types.wrap
  const toOptionalType = (type: unknown) =>
    type === undefined ? undefined : toType(type as ClassicType)

  const isConstruct = (signature: ClassicSignature): boolean => {
    if (signature.declaration !== undefined)
      switch (ast.wrap(signature.declaration).kind) {
        case SyntaxKind.Constructor:
        case SyntaxKind.ConstructSignature:
        case SyntaxKind.ConstructorType:
          return true
        default:
          return false
      }
    if (signature.target !== undefined) return isConstruct(signature.target)
    // The constructor of a class that does not declare one has no declaration.
    const classSymbol = signature.getReturnType().getSymbol()
    if (classSymbol?.valueDeclaration === undefined) return false
    const classType = classic('getTypeOfSymbol')(classSymbol) as ClassicType
    return classType.getConstructSignatures().includes(signature)
  }

  const typeArgumentsOf = (signature: Signature) =>
    // Undefined for a signature that is not generic.
    (
      (classic('getTypeArgumentsForResolvedSignature')(signatures.unwrap(signature)) ??
        []) as readonly ClassicType[]
    ).map(toType)

  const signatures: WrapperPairs<ClassicSignature, Signature> = createWrapperPairs(
    'signature',
    (signature) => ({
      id: nextId(),
      get declaration() {
        return signature.declaration === undefined ? undefined : handleOf(signature.declaration)
      },
      hasRestParameter: (signature.flags & hasRestParameter) !== 0,
      get isConstruct() {
        return isConstruct(signature)
      },
      isAbstract: (signature.flags & abstractSignature) !== 0,
      getTypeParameters: () => (signature.getTypeParameters() ?? []).map(toType),
      getParameters: () => signature.getParameters().map(toSymbol),
      getThisParameter: () => toOptionalSymbol(signature.thisParameter),
      getReturnType: () => toType(signature.getReturnType()),
      getTarget: () => (signature.target === undefined ? undefined : toSignature(signature.target)),
      getTypeArguments: () => typeArgumentsOf(toSignature(signature)),
      getTypeParameterAtPosition: (position) =>
        toType(signature.getTypeParameterAtPosition(position)),
    }),
    ensureAlive,
  )
  const toSignature = signatures.wrap

  const toIndexInfo = (info: ClassicIndexInfo): IndexInfo => ({
    keyType: toType(info.keyType),
    valueType: toType(info.type),
    isReadonly: info.isReadonly,
    declaration: info.declaration === undefined ? undefined : (handleOf(info.declaration) as never),
  })

  const toClassicIndexInfo = (info: IndexInfo): ClassicIndexInfo => {
    const declaration = info.declaration?.resolve()
    return {
      keyType: types.unwrap(info.keyType),
      type: types.unwrap(info.valueType),
      isReadonly: info.isReadonly,
      ...(declaration && { declaration: ast.unwrap(declaration) as ClassicNode }),
    }
  }

  const toTypePredicate = (predicate: ClassicTypePredicate): TypePredicate => ({
    kind: typePredicateKindOf(predicate.kind),
    parameterName: predicate.parameterName,
    parameterIndex: predicate.parameterIndex,
    type: toOptionalType(predicate.type),
  })

  const toClassicTypeFormatFlags = createFlagTranslator(TypeFormatFlags, ts.TypeFormatFlags)
  const toClassicNodeBuilderFlags = createFlagTranslator(NodeBuilderFlags, ts.NodeBuilderFlags)
  const toClassicPredicateKind = createEnumTranslator(TypePredicateKind, ts.TypePredicateKind, 0)

  const targetSymbolOf = (symbol: ClassicSymbol) => {
    if ((checkFlagsOf(ts.getCheckFlags(symbol)) & CheckFlags.Instantiated) === 0) return symbol
    return symbol.links?.target ?? symbol.target ?? symbol
  }

  const nonMissingTypeOf = (symbol: ClassicSymbol) => {
    const type = classic('getTypeOfSymbol')(symbol) as ClassicType
    if ((symbolFlagsOf(symbol.flags) & SymbolFlags.Optional) === 0) return type
    // Only `exactOptionalPropertyTypes` gives optional properties an `undefined` of their own.
    const isMissing = (member: ClassicType) =>
      (typeFlagsOf(member.flags) & TypeFlags.Undefined) !== 0 &&
      member !== classic('getUndefinedType')()
    const members = type.types ?? [type]
    if (!members.some(isMissing)) return type
    return classic('getUnionType')(members.filter((member) => !isMissing(member))) as ClassicType
  }

  const symbolOfNode = (node: ClassicNode) => {
    const { symbol, name } = node
    // A member with a computed name gets its real symbol only when TypeScript looks for it.
    const isLateBound = symbol?.escapedName === '__computed' && name !== undefined
    const declared = (isLateBound ? classic('getSymbolAtLocation')(name) : undefined) ?? symbol
    return declared === undefined
      ? undefined
      : toSymbol(classic('getMergedSymbol')(declared) as ClassicSymbol)
  }

  const nodeAt = (file: DocumentIdentifier, position: number) =>
    touchingNode(ts, sourceFileOf(file), position)

  const referencesIn = (sourceFile: ClassicCheckerSourceFile, symbol: CheckerSymbol) => {
    // TypeScript replaces some symbols with a merged one when it computes types.
    const current = toSymbol(classic('getMergedSymbol')(symbols.unwrap(symbol)) as ClassicSymbol)
    const isReference = (node: Identifier) =>
      methods.getSymbolAtLocation(node) === current ||
      (isShorthandPropertyAssignment(node.parent) &&
        methods.getShorthandAssignmentValueSymbol(node.parent) === current) ||
      (isExportSpecifier(node.parent) &&
        methods.getExportSpecifierLocalTargetSymbol(node.parent) === current)
    const nodes = positionsOf(symbol.name, sourceFile.text).map((position) =>
      ts.getTouchingPropertyName(sourceFile, position),
    )
    return nodes.filter((node) => {
      const wrapped = ast.wrap(node)
      return isIdentifier(wrapped) && wrapped.text === symbol.name && isReference(wrapped)
    })
  }

  /** What 5.1 and later answer themselves. */
  const symbolFlagsThroughAliases = (symbol: CheckerSymbol, excludeTypeOnlyMeanings = false) => {
    const isTypeOnly = () =>
      classic('getTypeOnlyAliasDeclaration')(symbols.unwrap(symbol)) !== undefined
    if (excludeTypeOnlyMeanings && isTypeOnly()) return symbol.flags
    return aliasedFlags(symbol, methods)
  }

  const typeSource = createTypeSource(
    ts,
    (node) => classic('getTypeFromTypeNode')(node) as ClassicType,
  )
  /** Asks a method that 5.1 added, or finds the type without it. */
  const addedType = (method: AddedTypeMethod, find: () => ClassicType, ...args: unknown[]) =>
    toType(
      typeof checker[method] === 'function' ? (classic(method)(...args) as ClassicType) : find(),
    )

  const handwritten: Partial<Checker> = {
    getSymbolAtLocation: (node) =>
      isNamelessIn71(node)
        ? undefined
        : toOptionalSymbol(classic('getSymbolAtLocation')(ast.unwrap(node))),
    getTypeAtLocation: (node) => {
      // Classic TypeScript does not count `export default value` to the declarations.
      const exported = isExportAssignment(node) ? methods.getSymbolOfNode(node) : undefined
      if (exported !== undefined) return methods.getTypeOfSymbol(exported)
      const location = ast.unwrap(isNamelessIn71(node) ? node.parent.parent : typeLocationOf(node))
      // Classic TypeScript assumes declaration nodes have a parent, which a source file lacks.
      if (node.kind === SyntaxKind.SourceFile) {
        const symbol = classic('getSymbolAtLocation')(location)
        if (symbol !== undefined)
          return toType(classic('getTypeOfSymbolAtLocation')(symbol, location) as ClassicType)
      }
      return toType(classic('getTypeAtLocation')(location) as ClassicType)
    },
    // The classic checker takes the location before the meaning.
    resolveName: (name, meaning, location, excludeGlobals = false) =>
      toOptionalSymbol(
        classic('resolveName')(
          name,
          location && ast.unwrap(location),
          toClassicSymbolFlags(meaning),
          excludeGlobals,
        ),
      ),
    getSymbolOfNode: (node) => symbolOfNode(ast.unwrap(node) as ClassicNode),
    getSymbolOfDeclaration: (node) =>
      symbolOfNode(ast.unwrap(node) as ClassicNode) as CheckerSymbol,
    getSymbolOfSourceFile: oneOrMany((file) => symbolOfNode(sourceFileOf(file))),
    getSymbolAtPosition: atOneOrMany((file, position) =>
      methods.getSymbolAtLocation(ast.wrap(nodeAt(file, position))),
    ),
    getTypeAtPosition: atOneOrMany((file, position) =>
      methods.getTypeAtLocation(ast.wrap(nodeAt(file, position))),
    ),
    getReferencesToSymbolInFile: (file, symbol) =>
      referencesIn(sourceFileOf(file), symbol).map(handleOf),
    getTargetSymbol: (symbol) => toSymbol(targetSymbolOf(symbols.unwrap(symbol))),
    getNonMissingTypeOfSymbol: (symbol) => toType(nonMissingTypeOf(symbols.unwrap(symbol))),
    getSymbolFlags: (symbol, excludeTypeOnlyMeanings) => {
      if (typeof checker.getSymbolFlags !== 'function')
        return symbolFlagsThroughAliases(symbol, excludeTypeOnlyMeanings)
      const flags = classic('getSymbolFlags')(symbols.unwrap(symbol), excludeTypeOnlyMeanings)
      return flags === ts.SymbolFlags.All ? SymbolFlags.All : symbolFlagsOf(flags as number)
    },
    isReadonlySymbol: (symbol) =>
      isReadonlySymbol(
        symbol,
        {
          checkFlags: checkFlagsOf(ts.getCheckFlags(symbols.unwrap(symbol))),
          // Includes the modifiers that JSDoc tags stand for, which are not in the syntax tree.
          modifierFlags: () =>
            modifierFlagsOf(ts.getDeclarationModifierFlagsFromSymbol(symbols.unwrap(symbol))),
        },
        methods,
      ),
    getResolvedSymbol: (node) =>
      methods.resolveName(node.text, SymbolFlags.Value | SymbolFlags.ExportValue, node),
    getSymbolsOfParameterPropertyDeclaration: (node) => {
      const [parameter, property] = classic('getSymbolsOfParameterPropertyDeclaration')(
        ast.unwrap(node),
        (node.name as Identifier).text,
      ) as [ClassicSymbol, ClassicSymbol]
      return { parameter: toSymbol(parameter), property: toSymbol(property) }
    },
    getReducedType: (type) => type.getReducedType(),
    getConstraintOfTypeParameter: (type) => type.getConstraint(),
    isTupleTypeTarget: (type) => type.isTupleTypeTarget(),
    isUnknownSignature,
    getRestTypeOfSignature: (signature) => {
      const position = signature.getParameters().length - 1
      const parameter = signature.getParameters()[position]
      const restType = () => {
        if (!signature.hasRestParameter || parameter === undefined) return undefined
        const type = methods.getTypeOfSymbol(parameter)
        if (!type.isTupleType()) return type
        const { elementFlags, fixedLength } = type.getTarget()
        return elementFlags.some((flags) => (flags & ElementFlags.Variable) !== 0)
          ? methods.getParameterType(signature, position + fixedLength)
          : undefined
      }
      // TypeScript itself takes the element type of what a tuple repeats, not that type as it is.
      const type = restType()
      return (type && methods.getIndexTypeOfType(type, IndexKind.Number)) ?? methods.getAnyType()
    },
    // `typeToString` and `signatureToString` write to a text without line breaks, which
    // `MultilineObjectLiterals` asks for.
    typeToString: (type, enclosingDeclaration, flags) =>
      classic('writeType')(
        types.unwrap(type),
        enclosingDeclaration && ast.unwrap(enclosingDeclaration),
        flags && toClassicTypeFormatFlags(flags),
        ts.createTextWriter('\n'),
      ) as string,
    signatureToString: (signature, enclosingDeclaration, flags) => {
      const callSignature = undefined
      return classic('writeSignature')(
        signatures.unwrap(signature),
        enclosingDeclaration && ast.unwrap(enclosingDeclaration),
        flags && toClassicTypeFormatFlags(flags),
        callSignature,
        ts.createTextWriter('\n'),
      ) as string
    },
    typePredicateToString: (predicate, enclosingDeclaration, flags) =>
      classic('typePredicateToString')(
        {
          ...predicate,
          kind: toClassicPredicateKind(predicate.kind),
          type: predicate.type && types.unwrap(predicate.type),
        },
        enclosingDeclaration && ast.unwrap(enclosingDeclaration),
        flags && toClassicTypeFormatFlags(flags),
      ) as string,
    getBaseTypes: (type) => {
      const classicType = types.unwrap(type)
      return classicType.isClassOrInterface()
        ? (classic('getBaseTypes')(classicType) as readonly ClassicType[]).map(toType)
        : []
    },
    getParentOfSymbol: (symbol) => symbol.getParent(),
    // The classic checker has it under another name, and takes the module last.
    getMemberInModuleExports: (symbol, name) =>
      toOptionalSymbol(classic('tryGetMemberInModuleExports')(name, symbols.unwrap(symbol))),
    getTypeArgumentsForResolvedSignature: typeArgumentsOf,
    symbolToTypeParameterDeclarations: (symbol, enclosingDeclaration, flags) => {
      const ofFunction = functionTypeParametersOf(symbol, methods)
      const nodes =
        ofFunction === undefined
          ? (
              classic('symbolToTypeParameterDeclarations')(
                symbols.unwrap(symbol),
                enclosingDeclaration && ast.unwrap(enclosingDeclaration),
                flags && toClassicNodeBuilderFlags(flags),
              ) as readonly ClassicNode[] | undefined
            )?.map((node) => wrapBuiltNode(node, flags) as TypeParameterDeclaration)
          : ofFunction.flatMap(
              (parameter) =>
                methods.typeParameterToDeclaration(parameter, enclosingDeclaration, flags) ?? [],
            )
      return nodes?.length ? nodes : undefined
    },
    getUnknownType: () => addedType('getUnknownType', () => typeSource.keyword('unknown')),
    getBigIntType: () => addedType('getBigIntType', () => typeSource.keyword('bigint')),
    getNonPrimitiveType: () => addedType('getNonPrimitiveType', () => typeSource.keyword('object')),
    getStringLiteralType: (value) =>
      addedType('getStringLiteralType', () => typeSource.string(value), value),
    getNumberLiteralType: (value) =>
      addedType('getNumberLiteralType', () => typeSource.number(value), value),
    // Classic TypeScript keeps the sign of a bigint apart from its digits.
    getBigIntLiteralType: (value) =>
      addedType('getBigIntLiteralType', () => typeSource.bigInt(value), {
        negative: value < 0n,
        base10Value: String(value < 0n ? -value : value),
      }),
    getDocumentationCommentOfSymbol: (symbol) =>
      commentToString(symbols.unwrap(symbol).getDocumentationComment(checker)),
    // `symbol.getJsDocTags` would add the tags of overridden members, which 7.1 leaves out.
    getJsDocTagsOfSymbol: (symbol) => {
      const declarations = symbols.unwrap(symbol).declarations ?? []
      const tags = declarations.flatMap((declaration) => {
        const all = ts.JsDoc.getJsDocTagsFromDeclarations([declaration], checker)
        // Classic appends the enclosing declaration's @param or @template tags after
        // any tags written directly on the parameter. 7.1 keeps only the direct tags.
        if (declaration.kind === ts.SyntaxKind.Parameter) {
          const enclosing = ts.getJSDocParameterTags(declaration)
          if (!enclosing.length) return all
          // Count the direct tags before classic expands nested properties like
          // @param opts.a into extra entries in the enclosing tag's output.
          return all.slice(0, ts.getJSDocTags(declaration).length - enclosing.length)
        }
        if (declaration.kind === ts.SyntaxKind.TypeParameter)
          return all.slice(0, all.length - ts.getJSDocTypeParameterTags(declaration).length)
        return all
      })
      return tags.map(({ name, text }) =>
        text === undefined ? { name } : { name, text: tagTextToString(text) },
      )
    },
  }

  const wrapBuiltNode = (foreign: ForeignNode, flags = NodeBuilderFlags.None): Node => {
    const node = ast.wrapBuilt(foreign)
    if ((flags & NodeBuilderFlags.UseSingleQuotesForStringLiteralType) === 0) return node

    // Classic builders omit this flag on import type arguments.
    const visit = (child: Node): Node => {
      const visited = visitEachChild(child, visit) as Node
      if (
        !isImportTypeNode(visited) ||
        !isLiteralTypeNode(visited.argument) ||
        !isStringLiteral(visited.argument.literal)
      )
        return visited
      const literal = visited.argument.literal
      if ((literal.tokenFlags & TokenFlags.SingleQuote) !== 0) return visited
      const argument = updateLiteralTypeNode(
        visited.argument,
        createStringLiteral(literal.text, literal.tokenFlags | TokenFlags.SingleQuote),
      )
      return updateImportTypeNode(
        visited,
        argument,
        visited.attributes,
        visited.qualifier,
        visited.typeArguments,
      )
    }
    const quoted = visit(node)
    return quoted === node ? node : toDetachedTree(quoted)
  }

  const methods = createCheckerMethods(
    classic,
    {
      toForeign: {
        node: ast.unwrap,
        symbol: symbols.unwrap,
        type: types.unwrap,
        signature: signatures.unwrap,
        symbolFlags: toClassicSymbolFlags,
        typeFlags: createFlagTranslator(TypeFlags, ts.TypeFlags),
        typeFormatFlags: toClassicTypeFormatFlags,
        symbolFormatFlags: createFlagTranslator(SymbolFormatFlags, ts.SymbolFormatFlags),
        nodeBuilderFlags: toClassicNodeBuilderFlags,
        syntaxKind: createEnumTranslator(
          SyntaxKind,
          ts.SyntaxKind,
          ts.SyntaxKind.Unknown as number,
        ),
        indexInfo: toClassicIndexInfo,
      },
      fromForeign: {
        symbol: toSymbol,
        type: toType,
        signature: toSignature,
        indexInfo: toIndexInfo,
        typePredicate: toTypePredicate,
        node: wrapBuiltNode,
      },
    },
    handwritten,
  )
  return methods
}

/** How a classic checker provides a method of 7.1's checker. */
export const classicCheckerCapability = (
  checker: ClassicTypeChecker,
  method: CheckerMethod,
): Capability => {
  switch (method) {
    // Rendered from the symbol's documentation parts, which every version has.
    case 'getDocumentationCommentOfSymbol':
    case 'getJsDocTagsOfSymbol':
    case 'getParentOfSymbol':
    // Rebuilt from other answers, as they are not on the classic checker.
    case 'getSymbolOfNode':
    case 'getSymbolOfDeclaration':
    case 'getSymbolOfSourceFile':
    case 'getSymbolAtPosition':
    case 'getTypeAtPosition':
    case 'getReferencesToSymbolInFile':
    case 'getTargetSymbol':
    case 'getNonMissingTypeOfSymbol':
    case 'getResolvedSymbol':
    case 'getReducedType':
    case 'getConstraintOfTypeParameter':
    case 'getRestTypeOfSignature':
    case 'isReadonlySymbol':
    case 'isTupleTypeTarget':
    case 'isUnknownSignature':
      return 'emulated'
    case 'getSymbolFlags':
    case 'getUnknownType':
    case 'getBigIntType':
    case 'getNonPrimitiveType':
    case 'getStringLiteralType':
    case 'getNumberLiteralType':
    case 'getBigIntLiteralType':
      return typeof checker[method] === 'function' ? 'native' : 'emulated'
    default: {
      const name = method === 'getMemberInModuleExports' ? 'tryGetMemberInModuleExports' : method
      return typeof checker[name] === 'function' ? 'native' : 'unavailable'
    }
  }
}
