export type { APIOptions, Bridge } from './api'
export { API } from './api'
export type { Approximation } from './approximation'
export { ApproximationError } from './approximation'
export type { BackendInfo, BackendKind } from './backend/loadBackend'
export { findTypeScriptInstallations, UnsupportedTypeScriptError } from './backend/loadBackend'
export type { Capability, CheckerFeature, Feature } from './capability'
export { features } from './capability'
export type {
  BigIntLiteralType,
  BooleanLiteralType,
  Checker,
  CheckerMethod,
  ConditionalType,
  ConditionalTypeRoot,
  FreshableType,
  GenericType,
  IndexedAccessType,
  IndexInfo,
  IndexType,
  InterfaceType,
  IntersectionType,
  IntrinsicType,
  JSDocTagInfo,
  LiteralType,
  MappedType,
  NodeHandle,
  NumberLiteralType,
  ObjectType,
  Project,
  Signature,
  StringLiteralType,
  StringMappingType,
  SubstitutionType,
  Symbol,
  TemplateLiteralType,
  TupleType,
  TupleTypeReference,
  Type,
  TypeAlias,
  TypeParameter,
  TypePredicate,
  TypeReference,
  UnionOrIntersectionType,
  UnionType,
  UniqueESSymbolType,
} from './checker'
export { UnavailableError } from './checker'
export type { CompilerOptions } from './compilerOptions'
export type { Diagnostic, DiagnosticPosition, DiagnosticSourceLine } from './diagnostic'
export { documentURIToFileName, fileNameToDocumentURI } from './documentUri'
export {
  DiagnosticCategory,
  JsxEmit,
  ModuleDetectionKind,
  ModuleKind,
  ModuleResolutionKind,
  NewLineKind,
  ScriptTarget,
} from './enums'
export type { FormatCodeSettings } from './formatCodeSettings'
export type { DefaultsMode } from './prepareConfigJson'
export type {
  ConfiguredProject,
  DocumentIdentifier,
  JsonConfigFileLocation,
  ParsedCommandLine,
  Program,
  ProjectReference,
  ReadConfigFileResponse,
  TypeAcquisition,
} from './program'
export type { CreateSourceFileOptions, RetainedSourceFile } from './retainedSourceFile'
export {
  isBigIntLiteralType,
  isBooleanLiteralType,
  isClassOrInterfaceType,
  isConditionalType,
  isErrorType,
  isIndexedAccessType,
  isIndexType,
  isIntersectionType,
  isIntrinsicType,
  isLiteralType,
  isNumberLiteralType,
  isObjectType,
  isStringLiteralType,
  isStringMappingType,
  isSubstitutionType,
  isTemplateLiteralType,
  isTupleType,
  isTupleTypeTarget,
  isTypeParameter,
  isTypeReference,
  isUnionType,
  isUniqueESSymbolType,
} from './typeGuards'
export type { FormatDiagnosticsHost } from './typescript71/dist/api/diagnosticFormatter.js'
export {
  flattenDiagnosticMessage,
  formatDiagnostics,
  formatDiagnosticsWithColorAndContext,
} from './typescript71/dist/api/diagnosticFormatter.js'
export { sortAndDeduplicateDiagnostics } from './typescript71/dist/api/diagnosticUtils.js'
export { CaseSensitivity } from './typescript71/enums/caseSensitivity.js'
export { CheckFlags } from './typescript71/enums/checkFlags.js'
export { ElementFlags } from './typescript71/enums/elementFlags.js'
export { IndexKind } from './typescript71/enums/indexKind.js'
export { ModifierFlags } from './typescript71/enums/modifierFlags.js'
export { NodeBuilderFlags } from './typescript71/enums/nodeBuilderFlags.js'
export { ObjectFlags } from './typescript71/enums/objectFlags.js'
export { ScriptKind } from './typescript71/enums/scriptKind.js'
export { SignatureFlags } from './typescript71/enums/signatureFlags.js'
export { SignatureKind } from './typescript71/enums/signatureKind.js'
export { SymbolFlags } from './typescript71/enums/symbolFlags.js'
export { SymbolFormatFlags } from './typescript71/enums/symbolFormatFlags.js'
export { TypeFlags } from './typescript71/enums/typeFlags.js'
export { TypeFormatFlags } from './typescript71/enums/typeFormatFlags.js'
export { TypePredicateKind } from './typescript71/enums/typePredicateKind.js'
