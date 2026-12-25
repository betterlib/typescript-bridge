import type {
  BigIntLiteralType,
  BooleanLiteralType,
  ConditionalType,
  IndexedAccessType,
  IndexType,
  InterfaceType,
  IntersectionType,
  IntrinsicType,
  LiteralType,
  NumberLiteralType,
  ObjectType,
  StringLiteralType,
  StringMappingType,
  SubstitutionType,
  TemplateLiteralType,
  TupleType,
  TupleTypeReference,
  Type,
  TypeParameter,
  TypeReference,
  UnionType,
  UniqueESSymbolType,
} from './checker'

/**
 * Whether this is a union type, such as `string | number`.
 *
 * Like the other functions here, it asks the method of the same purpose on the type, and can be
 * passed to functions such as `filter`.
 *
 * @example
 * const unions = checker.getTypeArguments(type).filter(isUnionType)
 */
export const isUnionType = (type: Type): type is UnionType => type.isUnionType()

export const isIntersectionType = (type: Type): type is IntersectionType =>
  type.isIntersectionType()

export const isObjectType = (type: Type): type is ObjectType => type.isObjectType()

/** The same as `type.isClassOrInterface()`. */
export const isClassOrInterfaceType = (type: Type): type is InterfaceType =>
  type.isClassOrInterface()

/** Whether this is a built-in type such as `string`, `any` or `never`. */
export const isIntrinsicType = (type: Type): type is IntrinsicType => type.isIntrinsicType()

/** Whether this stands for a type that could not be determined, such as an unresolved name. */
export const isErrorType = (type: Type) => type.isErrorType()

export const isLiteralType = (type: Type): type is LiteralType => type.isLiteralType()

export const isStringLiteralType = (type: Type): type is StringLiteralType =>
  type.isStringLiteralType()

export const isNumberLiteralType = (type: Type): type is NumberLiteralType =>
  type.isNumberLiteralType()

export const isBigIntLiteralType = (type: Type): type is BigIntLiteralType =>
  type.isBigIntLiteralType()

export const isBooleanLiteralType = (type: Type): type is BooleanLiteralType =>
  type.isBooleanLiteralType()

export const isUniqueESSymbolType = (type: Type): type is UniqueESSymbolType =>
  type.isUniqueESSymbolType()

export const isTypeReference = (type: Type): type is TypeReference => type.isTypeReference()

/** Whether this is a tuple, such as `[string, number]`. */
export const isTupleType = (type: Type): type is TupleTypeReference => type.isTupleType()

/** Whether this is the generic type that tuples of one shape refer to. */
export const isTupleTypeTarget = (type: Type): type is TupleType => type.isTupleTypeTarget()

/** Whether this is a `keyof T` that depends on a type parameter. */
export const isIndexType = (type: Type): type is IndexType => type.isIndexType()

export const isIndexedAccessType = (type: Type): type is IndexedAccessType =>
  type.isIndexedAccessType()

export const isConditionalType = (type: Type): type is ConditionalType => type.isConditionalType()

export const isSubstitutionType = (type: Type): type is SubstitutionType =>
  type.isSubstitutionType()

export const isTemplateLiteralType = (type: Type): type is TemplateLiteralType =>
  type.isTemplateLiteralType()

/** Whether this is an intrinsic string type such as `Uppercase<T>`. */
export const isStringMappingType = (type: Type): type is StringMappingType =>
  type.isStringMappingType()

export const isTypeParameter = (type: Type): type is TypeParameter => type.isTypeParameter()
