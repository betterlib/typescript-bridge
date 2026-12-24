import type { ForeignNode } from '../ast/createForeignAst'
import { createEnumTranslator, createFlagTranslator } from '../ast/enumTranslator'
import type { UnstableAst } from '../ast/unstableAst'
import type { Capability } from '../capability'
import {
  type Checker,
  type CheckerMethod,
  type Symbol as CheckerSymbol,
  type IndexInfo,
  type NodeHandle,
  type Signature,
  type Type,
  type TypePredicate,
  UnavailableError,
} from '../checker'
import type { CompilerOptions } from '../compilerOptions'
import { lazy } from '../lazy'
import type { DocumentIdentifier } from '../program'
import type {
  ConstructorDeclaration,
  Declaration,
  Identifier,
  Node,
  SourceFile,
} from '../typescript71/dist/ast/ast.js'
import { getTouchingPropertyName } from '../typescript71/dist/ast/astnav.js'
import { isIdentifier, isPartOfTypeNode, isQualifiedName } from '../typescript71/dist/ast/is.js'
import { getCombinedModifierFlags } from '../typescript71/dist/ast/utils.js'
import { CheckFlags } from '../typescript71/enums/checkFlags.js'
import { ElementFlags } from '../typescript71/enums/elementFlags.js'
import { IndexKind } from '../typescript71/enums/indexKind.js'
import { NodeBuilderFlags } from '../typescript71/enums/nodeBuilderFlags.js'
import { ObjectFlags } from '../typescript71/enums/objectFlags.js'
import { SymbolFlags } from '../typescript71/enums/symbolFlags.js'
import { SymbolFormatFlags } from '../typescript71/enums/symbolFormatFlags.js'
import { SyntaxKind } from '../typescript71/enums/syntaxKind.js'
import { TypeFlags } from '../typescript71/enums/typeFlags.js'
import { TypeFormatFlags } from '../typescript71/enums/typeFormatFlags.js'
import { TypePredicateKind } from '../typescript71/enums/typePredicateKind.js'
import { createAccessibleNames } from './accessibleSymbolName'
import { aliasedFlags } from './aliasedFlags'
import { awaitedTypeOf } from './awaitedTypeOf'
import { createCheckerMethods } from './createCheckerMethods'
import { createMethodLookup, type MethodLookup } from './createMethodLookup'
import { createNodeBuilders } from './createNodeBuilders'
import { createTypeTests, type TypeTests } from './createTypeTests'
import { createWrapperPairs, type WrapperPairs } from './createWrapperPairs'
import { declaredSymbol } from './declaredSymbol'
import { hiddenTupleParameters } from './hiddenTupleParameters'
import { isImplementationOfOverload } from './isImplementationOfOverload'
import { isOptionalParameter } from './isOptionalParameter'
import { isReadonlySymbol } from './isReadonlySymbol'
import { isUnknownSignature } from './isUnknownSignature'
import { isValidPropertyAccess } from './isValidPropertyAccess'
import { keepTrailingCommas, type PrintedSignature } from './keepTrailingCommas'
import { atOneOrMany, oneOrMany } from './oneOrMany'
import { rootSymbolsOf } from './rootSymbolsOf'
import { singleLine } from './singleLine'
import { typeLocationOf } from './typeLocationOf'
import { writtenSymbolName } from './writtenSymbolName'

/** The internal name of a #private member, such as `__#1@#p`. */
const privateNameMangling = /^__#\d+@/

/** The check flags that differ from those of 7.1. TypeScript 7.0 has no enum to read them from. */
const lateBoundFlag = 1 << 12
const mappedFlag = 1 << 18

type EnumObject = Readonly<Record<string, string | number>>

type UnstableNodeHandle = { kind: number; path: string; resolve: () => ForeignNode | undefined }

type UnstableSymbol = {
  id: number
  checkFlags: number
  name: string
  escapedName: string
  flags: number
  declarations?: readonly UnstableNodeHandle[]
  valueDeclaration?: UnstableNodeHandle
  getParent: () => UnstableSymbol | undefined
  getMembers: () => ReadonlyMap<string, UnstableSymbol>
  getExports: () => ReadonlyMap<string, UnstableSymbol>
  getExportSymbol: () => UnstableSymbol
}

type UnstableType = {
  id: number
  flags: number
  getSymbol: () => UnstableSymbol | undefined
  getAliasSymbol: () => UnstableSymbol | undefined
  getAliasTypeArguments: () => readonly UnstableType[] | undefined
  getBaseTypes: () => readonly UnstableType[] | undefined
  objectFlags?: number
  texts?: readonly string[]
  isThisType?: boolean
  intrinsicName?: string
  value?: string | number | boolean | bigint
  freshType?: number
  regularType?: number
  elementFlags?: readonly number[]
  fixedLength?: number
  readonly?: boolean
  getTypes: () => readonly UnstableType[] | undefined
  getTarget: () => UnstableType
  getFreshType: () => UnstableType
  getRegularType: () => UnstableType
  getObjectType: () => UnstableType
  getIndexType: () => UnstableType
  getCheckType: () => UnstableType
  getExtendsType: () => UnstableType
  getTrueType: () => UnstableType
  getFalseType: () => UnstableType
  getBaseType: () => UnstableType
  getConstraint: () => UnstableType
  getTypeParameters: () => readonly UnstableType[]
  getOuterTypeParameters: () => readonly UnstableType[]
  getLocalTypeParameters: () => readonly UnstableType[]
  isErrorType: () => boolean
}

type UnstableSignature = {
  id: number
  declaration?: UnstableNodeHandle
  hasRestParameter: boolean
  isConstruct: boolean
  isAbstract: boolean
  target?: number
  getTarget: () => UnstableSignature
  getTypeParameters: () => readonly UnstableType[] | undefined
  getParameters: () => readonly UnstableSymbol[]
  getThisParameter: () => UnstableSymbol | undefined
}

type UnstableIndexInfo = {
  keyType: UnstableType
  valueType: UnstableType
  isReadonly: boolean
  declaration?: UnstableNodeHandle
}

type UnstableTypePredicate = {
  kind: number
  parameterName?: string
  parameterIndex?: number
  type?: UnstableType
}

export type UnstableChecker = Readonly<Record<string, unknown>>

/** The enums and `Checker` class of `typescript/unstable/sync` that checker translation uses. */
export type UnstableCheckerModule = {
  Checker: { prototype: UnstableChecker }
  SymbolFlags: EnumObject
  TypeFlags: EnumObject
  ObjectFlags: EnumObject
  ElementFlags: EnumObject
  SignatureKind: EnumObject
  TypePredicateKind: EnumObject
  NodeBuilderFlags: EnumObject
}

// Methods 7.0's checker lacks that the wrapper rebuilds from the ones it has.
const emulatedMethods = [
  'getExportSymbolOfSymbol',
  'getParentOfSymbol',
  'getTypeOfPropertyOfType',
  'getIndexInfoOfType',
  'getIndexTypeOfType',
  'getSymbolOfNode',
  'getSymbolOfDeclaration',
  'getSymbolOfSourceFile',
  'getTargetSymbol',
  'getSymbolFlags',
  'getSymbolsOfParameterPropertyDeclaration',
  'getNonMissingTypeOfSymbol',
  'getReducedType',
  'isReadonlySymbol',
  'isTupleTypeTarget',
  'isUnknownSignature',
  'typePredicateToString',
  'getTrueType',
  'getFalseType',
  'getNonPrimitiveType',
  'isImplementationOfOverload',
  'isOptionalParameter',
  'signatureToString',
  'getFullyQualifiedName',
  'symbolToEntityName',
  'symbolToExpression',
  'symbolToParameterDeclaration',
  'symbolToTypeParameterDeclarations',
  'typeParameterToDeclaration',
  'indexInfoToIndexSignatureDeclaration',
  'getRootSymbols',
  'symbolToString',
  'getAwaitedType',
  'isValidPropertyAccess',
] as const satisfies readonly CheckerMethod[]

type EmulatedMethod = (typeof emulatedMethods)[number]

/** How TypeScript 7.0 provides a checker method, read from the installed `Checker` class. */
export const unstableCheckerCapability = (
  module: UnstableCheckerModule,
  method: CheckerMethod,
): Capability => {
  if ((emulatedMethods as readonly CheckerMethod[]).includes(method)) return 'emulated'
  return typeof module.Checker.prototype[method] === 'function' ? 'native' : 'unavailable'
}

/**
 * Presents TypeScript 7.0's checker with TypeScript 7.1's checker shape. 7.0's objects
 * already have most of 7.1's members; the wrapper translates flags and nodes, and builds
 * the type methods 7.0 lacks from checker calls.
 */
export const createUnstableChecker = (
  module: UnstableCheckerModule,
  checker: UnstableChecker,
  ast: UnstableAst,
  version: string,
  { strict = true, strictBindCallApply = strict }: CompilerOptions,
  {
    fileNameOf,
    sourceFileOf,
    printNode,
  }: {
    fileNameOf: (file: DocumentIdentifier) => string
    sourceFileOf: (file: DocumentIdentifier) => ForeignNode
    printNode: (node: ForeignNode, options: { neverAsciiEscape: boolean }) => string
  },
  ensureAlive: () => void = () => {},
) => {
  const symbolFlagsOf = createFlagTranslator(module.SymbolFlags, SymbolFlags)
  const typeFlagsOf = createFlagTranslator(module.TypeFlags, TypeFlags)
  const objectFlagsOf = createFlagTranslator(module.ObjectFlags, ObjectFlags)
  const elementFlagsOf = createFlagTranslator(module.ElementFlags, ElementFlags)
  const typePredicateKindOf = createEnumTranslator(
    module.TypePredicateKind,
    TypePredicateKind,
    TypePredicateKind.Identifier,
  )
  const callKind = module.SignatureKind.Call
  const constructKind = module.SignatureKind.Construct

  const unstable = createMethodLookup(checker, version)

  const handles = new WeakMap<UnstableNodeHandle, NodeHandle<Declaration>>()
  const handleOf = (handle: UnstableNodeHandle) => {
    const cached = handles.get(handle)
    if (cached !== undefined) return cached
    const wrapped: NodeHandle<Declaration> = {
      kind: ast.syntaxKindOf(handle.kind),
      path: handle.path,
      // Resolving asks the server, so it waits until the caller wants the node, as in 7.1.
      resolve: () => {
        ensureAlive()
        const resolved = handle.resolve()
        return resolved === undefined ? undefined : (ast.wrap(resolved) as Declaration)
      },
    }
    handles.set(handle, wrapped)
    return wrapped
  }
  const optionalHandleOf = (handle: UnstableNodeHandle | undefined) =>
    handle === undefined ? undefined : handleOf(handle)

  const tableOf = (table: ReadonlyMap<string, UnstableSymbol>) =>
    new Map([...table].map(([name, symbol]) => [name, toSymbol(symbol)]))

  const symbols: WrapperPairs<UnstableSymbol, CheckerSymbol> = createWrapperPairs(
    'symbol',
    (symbol) => ({
      id: symbol.id,
      // TypeScript 7.0 mangles #private names (`__#1@#p`) in `name` too; 7.1 and earlier do not.
      // `escapedName` carries the same mangling only for #private names on every version.
      name: privateNameMangling.test(symbol.escapedName)
        ? symbol.name.replace(privateNameMangling, '')
        : symbol.name,
      escapedName: symbol.escapedName,
      flags: symbolFlagsOf(symbol.flags),
      get declarations() {
        return (symbol.declarations ?? []).map(handleOf)
      },
      get valueDeclaration() {
        return optionalHandleOf(symbol.valueDeclaration)
      },
      getParent: () => toOptionalSymbol(symbol.getParent()),
      getMembers: () => tableOf(symbol.getMembers()),
      getExports: () => tableOf(symbol.getExports()),
      getExportSymbol: () => toSymbol(symbol.getExportSymbol()),
      getJsDocTags: (given) => given.getJsDocTagsOfSymbol(toSymbol(symbol)),
      getDocumentationComment: (given) => given.getDocumentationCommentOfSymbol(toSymbol(symbol)),
    }),
    ensureAlive,
  )
  const toSymbol = symbols.wrap
  const toOptionalSymbol = (symbol: unknown) =>
    symbol === undefined ? undefined : toSymbol(symbol as UnstableSymbol)
  const toSymbols = (list: unknown) => (list as readonly UnstableSymbol[]).map(toSymbol)

  const indexInfoOf = (type: UnstableType, kind: IndexKind) => {
    const keyType = unstable(kind === IndexKind.String ? 'getStringType' : 'getNumberType')()
    return (unstable('getIndexInfosOfType')(type) as readonly UnstableIndexInfo[]).find(
      (info) => info.keyType === keyType,
    )
  }

  const unavailable = (member: string) => (): never => {
    throw new UnavailableError(`type.${member}`, version)
  }

  const reducedTypeOf = (type: UnstableType): UnstableType => {
    const flags = typeFlagsOf(type.flags)
    const never = () => unstable('getNeverType')() as UnstableType
    // The server reduces a type only on the way to something else, such as its text.
    if ((flags & TypeFlags.Intersection) !== 0)
      return unstable('typeToString')(type) === 'never' ? never() : type
    if ((flags & TypeFlags.Union) === 0) return type

    const members = type.getTypes() ?? []
    const reduced = members.map(reducedTypeOf)
    if (reduced.every((member, index) => member === members[index])) return type
    const [first = never(), ...others] = reduced.filter((member) => member !== never())
    // There is no way to ask for the union of what is left.
    if (others.length > 0) throw new UnavailableError('type.getReducedType', version)
    return first
  }

  const functionPropertiesOf = (name: string) => {
    const meaning = module.SymbolFlags.Interface
    const symbol = unstable('resolveName')(
      strictBindCallApply ? name : 'Function',
      meaning,
      undefined,
      false,
    )
    if (symbol === undefined) return []
    return toSymbols(unstable('getPropertiesOfType')(unstable('getDeclaredTypeOfSymbol')(symbol)))
  }
  const callableProperties = lazy(() => functionPropertiesOf('CallableFunction'))
  const newableProperties = lazy(() => functionPropertiesOf('NewableFunction'))

  const apparentPropertiesOf = (type: UnstableType) => {
    const apparent = unstable('getApparentType')(type)
    const hasSignatures = (kind: string | number | undefined) =>
      (unstable('getSignaturesOfType')(apparent, kind) as readonly unknown[]).length > 0
    const added = (() => {
      if (hasSignatures(callKind)) return callableProperties()
      return hasSignatures(constructKind) ? newableProperties() : []
    })()
    const properties = toSymbols(unstable('getPropertiesOfType')(apparent))
    const own = new Set(properties.map(({ escapedName }) => escapedName))
    return [...properties, ...added.filter(({ escapedName }) => !own.has(escapedName))]
  }

  const uniqueSymbolNameOf = (type: UnstableType) => {
    const symbol = type.getSymbol() as UnstableSymbol
    return `__@${symbol.escapedName}@${symbol.id}`
  }

  const kindSpecificMembersOf = (type: UnstableType, tests: TypeTests) => ({
    getTypes: () => type.getTypes()?.map(toType),
    ...(tests.isIntrinsicType() && { intrinsicName: type.intrinsicName }),
    ...(tests.isLiteralType() && {
      value: type.value,
      getFreshType: () => toOptionalType(type.freshType && type.getFreshType()),
      getRegularType: () => toOptionalType(type.regularType && type.getRegularType()),
    }),
    ...(tests.isIndexedAccessType() && {
      getObjectType: () => toType(type.getObjectType()),
      getIndexType: () => toType(type.getIndexType()),
    }),
    ...(tests.isUniqueESSymbolType() && { escapedName: uniqueSymbolNameOf(type) }),
    ...(tests.isObjectType() && { objectFlags: objectFlagsOf(type.objectFlags ?? 0) }),
    ...(tests.isMappedType() && {
      getTypeParameter: unavailable('getTypeParameter'),
      getConstraintType: unavailable('getConstraintType'),
      getNameType: unavailable('getNameType'),
      getTemplateType: unavailable('getTemplateType'),
    }),
    ...(tests.isConditionalType() && {
      getRoot: unavailable('getRoot'),
      getCheckType: () => toType(type.getCheckType()),
      getExtendsType: () => toType(type.getExtendsType()),
      getTrueType: () => toType(type.getTrueType()),
      getFalseType: () => toType(type.getFalseType()),
    }),
    ...(tests.isSubstitutionType() && {
      getBaseType: () => toType(type.getBaseType()),
      getConstraint: () => toType(type.getConstraint()),
    }),
    ...(tests.isUnionType() && { getOrigin: unavailable('getOrigin') }),
    ...(tests.isTemplateLiteralType() && { texts: type.texts }),
    ...((tests.isTypeReference() || tests.isIndexType() || tests.isStringMappingType()) && {
      getTarget: () => toType(type.getTarget()),
    }),
    ...(tests.isClassOrInterface() && {
      getTypeParameters: () => type.getTypeParameters().map(toType),
      getOuterTypeParameters: () => type.getOuterTypeParameters().map(toType),
      getLocalTypeParameters: () => type.getLocalTypeParameters().map(toType),
      getThisType: unavailable('getThisType'),
    }),
    ...(tests.isTupleTypeTarget() && {
      // Left out for an empty tuple.
      elementFlags: (type.elementFlags ?? []).map(elementFlagsOf),
      fixedLength: type.fixedLength,
      readonly: type.readonly,
      ...hiddenTupleParameters,
    }),
    ...(tests.isTypeParameter() && {
      isThisType: type.isThisType ?? false,
      getConstraint: () => toOptionalType(unstable('getConstraintOfTypeParameter')(type)),
      getDefault: unavailable('getDefault'),
    }),
  })

  const types: WrapperPairs<UnstableType, Type> = createWrapperPairs(
    'type',
    (type) => {
      const flags = typeFlagsOf(type.flags)
      const tests = createTypeTests({
        flags,
        objectFlags: objectFlagsOf(type.objectFlags ?? 0),
        isErrorType: () => type.isErrorType(),
        isTupleType: () => unstable('isTupleType')(type) as boolean,
      })
      return {
        id: type.id,
        flags,
        getSymbol: () => toOptionalSymbol(type.getSymbol()),
        getAliasSymbol: () => toOptionalSymbol(type.getAliasSymbol()),
        getAliasTypeArguments: () => (type.getAliasTypeArguments() ?? []).map(toType),
        getProperties: () => toSymbols(unstable('getPropertiesOfType')(type)),
        getProperty: (propertyName) =>
          toOptionalSymbol(unstable('getPropertyOfType')(type, propertyName)),
        getApparentProperties: () => apparentPropertiesOf(type),
        getReducedType: () => toType(reducedTypeOf(type)),
        getApparentType: () => toType(unstable('getApparentType')(type) as UnstableType),
        getCallSignatures: () => toSignatures(unstable('getSignaturesOfType')(type, callKind)),
        getConstructSignatures: () =>
          toSignatures(unstable('getSignaturesOfType')(type, constructKind)),
        getNonNullableType: () => toType(unstable('getNonNullableType')(type) as UnstableType),
        getStringIndexType: () => toOptionalType(indexInfoOf(type, IndexKind.String)?.valueType),
        getNumberIndexType: () => toOptionalType(indexInfoOf(type, IndexKind.Number)?.valueType),
        getIndexInfos: () =>
          (unstable('getIndexInfosOfType')(type) as readonly UnstableIndexInfo[]).map(toIndexInfo),
        getBaseTypes: () => type.getBaseTypes()?.map(toType),
        ...tests,
        ...kindSpecificMembersOf(type, tests),
      }
    },
    ensureAlive,
  )
  const toType = types.wrap
  const toOptionalType = (type: unknown) =>
    type === undefined ? undefined : toType(type as UnstableType)

  const signatures: WrapperPairs<UnstableSignature, Signature> = createWrapperPairs(
    'signature',
    (signature) => ({
      id: signature.id,
      get declaration() {
        return optionalHandleOf(signature.declaration)
      },
      hasRestParameter: signature.hasRestParameter,
      isConstruct: signature.isConstruct,
      isAbstract: signature.isAbstract,
      getTypeParameters: () => (signature.getTypeParameters() ?? []).map(toType),
      getParameters: () => signature.getParameters().map(toSymbol),
      getThisParameter: () => toOptionalSymbol(signature.getThisParameter()),
      getReturnType: () => toType(unstable('getReturnTypeOfSignature')(signature) as UnstableType),
      getTarget: () =>
        signature.target === undefined ? undefined : toSignature(signature.getTarget()),
      getTypeArguments: () =>
        (
          unstable('getTypeArgumentsForResolvedSignature')(signature) as readonly UnstableType[]
        ).map(toType),
      getTypeParameterAtPosition: (position) => {
        const type = toType(unstable('getParameterType')(signature, position) as UnstableType)
        // 7.1 answers `keyof` of the class here, which 7.0 has no way to build.
        if (type.isIndexType()) {
          const target = type.getTarget()
          if (target.isTypeParameter() && target.isThisType)
            throw new UnavailableError('signature.getTypeParameterAtPosition', version)
        }
        return type
      },
    }),
    ensureAlive,
  )
  const toSignature = signatures.wrap
  const toSignatures = (list: unknown) => (list as readonly UnstableSignature[]).map(toSignature)

  const toIndexInfo = (info: UnstableIndexInfo): IndexInfo => ({
    keyType: toType(info.keyType),
    valueType: toType(info.valueType),
    isReadonly: info.isReadonly,
    declaration: optionalHandleOf(info.declaration) as IndexInfo['declaration'],
  })

  const toTypePredicate = (predicate: UnstableTypePredicate): TypePredicate => ({
    kind: typePredicateKindOf(predicate.kind),
    parameterName: predicate.parameterName,
    parameterIndex: predicate.parameterIndex,
    type: toOptionalType(predicate.type),
  })

  const nonMissingTypeOf = (symbol: UnstableSymbol) => {
    const type = unstable('getTypeOfSymbol')(symbol) as UnstableType
    if ((symbolFlagsOf(symbol.flags) & SymbolFlags.Optional) === 0) return type
    // Only `exactOptionalPropertyTypes` gives optional properties an `undefined` of their own.
    const isMissing = (member: UnstableType) =>
      (typeFlagsOf(member.flags) & TypeFlags.Undefined) !== 0 &&
      member !== unstable('getUndefinedType')()
    const isUnion = (typeFlagsOf(type.flags) & TypeFlags.Union) !== 0
    const members = (isUnion ? type.getTypes() : undefined) ?? [type]
    if (!members.some(isMissing)) return type
    const [first = unstable('getNeverType')() as UnstableType, ...others] = members.filter(
      (member) => !isMissing(member),
    )
    // There is no way to ask for the union of what is left.
    if (others.length > 0) throw new UnavailableError('checker.getNonMissingTypeOfSymbol', version)
    return first
  }

  const symbolOf = (node: Node, method: CheckerMethod) =>
    declaredSymbol(node, methods, () => {
      throw new UnavailableError(`checker.${method}`, version)
    })

  const booleanLiteralType = (name: 'true' | 'false') => {
    const boolean = unstable('getBooleanType')() as UnstableType
    return toType(boolean.getTypes()?.find(({ value }) => String(value) === name) as UnstableType)
  }

  /** The type `object`, which the standard library takes in `Object.create(o: object | null)`. */
  const nonPrimitiveType = () => {
    const { Interface } = SymbolFlags
    const objectConstructor = methods.resolveName('ObjectConstructor', Interface, undefined, false)
    const create =
      objectConstructor && methods.getDeclaredTypeOfSymbol(objectConstructor).getProperty('create')
    const parameterTypes = (create ? methods.getTypeOfSymbol(create).getCallSignatures() : [])
      .flatMap((signature) => signature.getParameters())
      .map((parameter) => methods.getTypeOfSymbol(parameter))
    const type = parameterTypes
      .flatMap((parameter) => (parameter.isUnionType() ? parameter.getTypes() : [parameter]))
      .find(({ flags }) => (flags & TypeFlags.NonPrimitive) !== 0)
    if (type === undefined) throw new UnavailableError('checker.getNonPrimitiveType', version)
    return type
  }

  const nameOnItsOwn = (symbol: CheckerSymbol, isExpression = true) => {
    const isLateBound = (symbols.unwrap(symbol).checkFlags & lateBoundFlag) !== 0
    return writtenSymbolName(symbol, { isLateBound, isExpression })
  }
  const accessibleNames = lazy(() => createAccessibleNames(nameOnItsOwn, methods, version))

  const qualifiedName = (symbol: CheckerSymbol): string => {
    const parent = symbol.getParent()
    const name = nameOnItsOwn(symbol)
    return parent === undefined ? name : `${qualifiedName(parent)}.${name}`
  }

  const symbolText: Checker['symbolToString'] = (
    symbol,
    enclosingDeclaration,
    meaning = SymbolFlags.All,
    flags = SymbolFormatFlags.AllowAnyNodeKind,
  ) => {
    const has = (flag: SymbolFormatFlags) => (flags & flag) !== 0
    const isExpression = has(SymbolFormatFlags.AllowAnyNodeKind)
    if (enclosingDeclaration === undefined || has(SymbolFormatFlags.DoNotIncludeSymbolChain))
      return nameOnItsOwn(symbol, isExpression)

    const name = accessibleNames().nameAt(symbol, enclosingDeclaration, {
      meaning,
      isExpression,
      onlyRequiredModules: has(SymbolFormatFlags.UseOnlyExternalAliasing),
      asker: 'symbolToString',
    })
    const isFile = symbol.declarations.some(({ kind }) => kind === SyntaxKind.SourceFile)
    if (!isExpression || !isFile || name !== symbol.name) return name
    // How to import a file depends on where from, which the type of its module shows.
    const type = methods.typeToString(methods.getTypeOfSymbol(symbol), enclosingDeclaration)
    const specifier = /^typeof import\((".*")\)$/.exec(type)?.[1]
    if (specifier === undefined) throw new UnavailableError('checker.symbolToString', version)
    return specifier
  }

  const signatureText = (
    signature: Signature,
    enclosingDeclaration: Node | undefined,
    flags: number,
  ) => {
    const isArrow = (flags & TypeFormatFlags.WriteArrowStyleSignature) !== 0
    const kind = signature.isConstruct
      ? isArrow
        ? SyntaxKind.ConstructorType
        : SyntaxKind.ConstructSignature
      : isArrow
        ? SyntaxKind.FunctionType
        : SyntaxKind.CallSignature
    const node = unstable('signatureToSignatureDeclaration')(
      signatures.unwrap(signature),
      ast.foreignSyntaxKindOf(kind),
      enclosingDeclaration && ast.unwrap(enclosingDeclaration),
      (flags & TypeFormatFlags.NodeBuilderFlagsMask) |
        NodeBuilderFlags.IgnoreErrors |
        NodeBuilderFlags.WriteTypeParametersInQualifiedName,
    )
    const print = (part: ForeignNode) => singleLine(printNode(part, { neverAsciiEscape: true }))
    const text = print(node as ForeignNode).replace(/;$/, '')
    return keepTrailingCommas(
      text,
      node as PrintedSignature,
      signature.declaration?.resolve(),
      print,
    )
  }

  /** The type a name in a type such as `Name<string>` stands for, where 7.0 answers `any`. */
  const typeOfTypeName = (node: Node) => {
    const isTypeName = (isIdentifier(node) || isQualifiedName(node)) && isPartOfTypeNode(node)
    const symbol = isTypeName ? methods.getSymbolAtLocation(node) : undefined
    return symbol && methods.getDeclaredTypeOfSymbol(symbol)
  }

  /** Methods 7.0 has too, but whose arguments or answers need more than wrapping. */
  const adjusted: Pick<
    Checker,
    | 'getTypeAtLocation'
    | 'getTypeAtPosition'
    | 'getSymbolAtPosition'
    | 'getReferencesToSymbolInFile'
  > = {
    getTypeAtLocation: (node) =>
      typeOfTypeName(node) ??
      toType(unstable('getTypeAtLocation')(ast.unwrap(typeLocationOf(node))) as UnstableType),
    getTypeAtPosition: atOneOrMany((file, position) => {
      const sourceFile = ast.wrap(sourceFileOf(file)) as SourceFile
      return (
        typeOfTypeName(getTouchingPropertyName(sourceFile, position)) ??
        toOptionalType(unstable('getTypeAtPosition')(fileNameOf(file), position))
      )
    }),
    getSymbolAtPosition: atOneOrMany((file, position) =>
      toOptionalSymbol(unstable('getSymbolAtPosition')(fileNameOf(file), position)),
    ),
    getReferencesToSymbolInFile: (file, symbol) =>
      (
        unstable('getReferencesToSymbolInFile')(
          fileNameOf(file),
          symbols.unwrap(symbol),
        ) as readonly UnstableNodeHandle[]
      ).map(handleOf),
  }

  const handwritten: Pick<Checker, EmulatedMethod> = {
    getSymbolOfNode: (node) => symbolOf(node, 'getSymbolOfNode'),
    getSymbolOfDeclaration: (node) => symbolOf(node, 'getSymbolOfDeclaration') as CheckerSymbol,
    getSymbolOfSourceFile: oneOrMany((file) =>
      toOptionalSymbol(unstable('getSymbolAtLocation')(sourceFileOf(file))),
    ),
    getParentOfSymbol: (symbol) => symbol.getParent(),
    getExportSymbolOfSymbol: (symbol) => toSymbol(symbols.unwrap(symbol).getExportSymbol()),
    getTypeOfPropertyOfType: (type, propertyName) => {
      const property = unstable('getPropertyOfType')(types.unwrap(type), propertyName)
      return property === undefined
        ? undefined
        : toType(unstable('getTypeOfSymbol')(property) as UnstableType)
    },
    getIndexInfoOfType: (type, kind) => {
      const info = indexInfoOf(types.unwrap(type), kind)
      return info && toIndexInfo(info)
    },
    getIndexTypeOfType: (type, kind) =>
      toOptionalType(indexInfoOf(types.unwrap(type), kind)?.valueType),
    getTargetSymbol: (symbol) => {
      const isInstantiated = (candidate: UnstableSymbol) =>
        (candidate.checkFlags & CheckFlags.Instantiated) !== 0
      const instantiated = symbols.unwrap(symbol)
      if (!isInstantiated(instantiated)) return symbol
      const target = instantiated.getParent()?.getMembers().get(instantiated.escapedName)
      if (target === undefined || isInstantiated(target))
        throw new UnavailableError('checker.getTargetSymbol', version)
      return toSymbol(target)
    },
    getSymbolFlags: (symbol, excludeTypeOnlyMeanings = false) => {
      if (excludeTypeOnlyMeanings && (symbol.flags & SymbolFlags.Alias) !== 0)
        throw new UnavailableError('checker.getSymbolFlags', version)
      return aliasedFlags(symbol, methods)
    },
    getSymbolsOfParameterPropertyDeclaration: (node) => {
      const declaringConstructor = node.parent as ConstructorDeclaration
      const name = (node.name as Identifier).text
      // Only the parameter is in scope in the body, and only the property is a member.
      const parameter =
        declaringConstructor.body &&
        methods.resolveName(
          name,
          SymbolFlags.FunctionScopedVariable,
          declaringConstructor.body,
          true,
        )
      const property = methods
        .getTypeAtLocation(declaringConstructor.parent)
        .getSymbol()
        ?.getMembers()
        .get(parameter?.escapedName ?? '')
      if (parameter === undefined || property === undefined)
        throw new TypeError('The node is not a parameter that declares a property.')
      return { parameter, property }
    },
    getNonMissingTypeOfSymbol: (symbol) => toType(nonMissingTypeOf(symbols.unwrap(symbol))),
    getTrueType: () => booleanLiteralType('true'),
    getFalseType: () => booleanLiteralType('false'),
    getNonPrimitiveType: nonPrimitiveType,
    isImplementationOfOverload: (node) => isImplementationOfOverload(node, methods),
    isOptionalParameter: (node) => isOptionalParameter(node, methods),
    getAwaitedType: (type) =>
      awaitedTypeOf(type, methods, () => {
        throw new UnavailableError('checker.getAwaitedType', version)
      }),
    isValidPropertyAccess: (node, propertyName) =>
      isValidPropertyAccess(node, propertyName, methods, () => {
        throw new UnavailableError('checker.isValidPropertyAccess', version)
      }),
    getFullyQualifiedName: qualifiedName,
    getRootSymbols: (symbol) => {
      const { checkFlags } = symbols.unwrap(symbol)
      const isOfSeveralTypes = (checkFlags & CheckFlags.Synthetic) !== 0
      const isMapped = (checkFlags & mappedFlag) !== 0
      const roots = isOfSeveralTypes ? undefined : rootSymbolsOf(symbol, isMapped, methods)
      if (roots === undefined) throw new UnavailableError('checker.getRootSymbols', version)
      return roots
    },
    symbolToString: symbolText,
    signatureToString: (signature, enclosingDeclaration, flags = TypeFormatFlags.None) =>
      signatureText(signature, enclosingDeclaration, flags),
    getReducedType: (type) => type.getReducedType(),
    isReadonlySymbol: (symbol) =>
      isReadonlySymbol(
        symbol,
        {
          checkFlags: symbols.unwrap(symbol).checkFlags,
          modifierFlags: () => {
            const declaration = symbol.valueDeclaration?.resolve()
            return declaration === undefined ? 0 : getCombinedModifierFlags(declaration)
          },
        },
        methods,
      ),
    isTupleTypeTarget: (type) => type.isTupleTypeTarget(),
    ...createNodeBuilders(
      {
        chainAt: (symbol, node, options) => accessibleNames().chainAt(symbol, node, options),
        nameOf: (symbol) => nameOnItsOwn(symbol, false),
      },
      () => methods,
      version,
    ),
    isUnknownSignature,
    typePredicateToString: ({ kind, parameterName, type }, enclosingDeclaration, flags) => {
      const isAssertion =
        kind === TypePredicateKind.AssertsThis || kind === TypePredicateKind.AssertsIdentifier
      return [
        ...(isAssertion ? ['asserts'] : []),
        parameterName ?? 'this',
        ...(type === undefined
          ? []
          : ['is', methods.typeToString(type, enclosingDeclaration, flags)]),
      ].join(' ')
    },
  }

  // 7.0 exports no TypeFormatFlags or SymbolFormatFlags; its checker is the same Go code
  // that 7.1 grew from, so the flags pass through.
  const sameFlags = (flags: number) => flags

  // Without a node to send, 7.0 answers with something too short to be one, and its client fails to decode that.
  const nodeOrNothing: MethodLookup =
    (method) =>
    (...args) => {
      try {
        return unstable(method)(...args)
      } catch (error) {
        if (error instanceof RangeError) return undefined
        throw error
      }
    }
  const buildsNode = (method: string) =>
    method === 'typeToTypeNode' || method === 'signatureToSignatureDeclaration'

  const methods = createCheckerMethods(
    (method) => (buildsNode(method) ? nodeOrNothing(method) : unstable(method)),
    {
      toForeign: {
        node: ast.unwrap,
        symbol: symbols.unwrap,
        type: types.unwrap,
        signature: signatures.unwrap,
        symbolFlags: createFlagTranslator(SymbolFlags, module.SymbolFlags),
        typeFlags: createFlagTranslator(TypeFlags, module.TypeFlags),
        typeFormatFlags: sameFlags,
        symbolFormatFlags: sameFlags,
        nodeBuilderFlags: createFlagTranslator(NodeBuilderFlags, module.NodeBuilderFlags),
        syntaxKind: ast.foreignSyntaxKindOf,
        // Only `indexInfoToIndexSignatureDeclaration` takes one, which 7.0 does not have.
        indexInfo: (info: IndexInfo) => info,
      },
      fromForeign: {
        symbol: toSymbol,
        type: toType,
        signature: toSignature,
        indexInfo: toIndexInfo,
        typePredicate: toTypePredicate,
        node: ast.wrapBuilt,
      },
    },
    { ...adjusted, ...handwritten },
  )
  return methods
}
