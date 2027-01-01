import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { CaseSensitivity } from 'typescript-7.1/path'
import type {
  API as API71,
  APIOptions as APIOptions71,
  Checker as Checker71,
  IndexInfo as IndexInfo71,
  NodeHandle as NodeHandle71,
  ParsedCommandLine as ParsedCommandLine71,
  Program as Program71,
  Project as Project71,
  RawCompilerOptions,
  Signature as Signature71,
  Symbol as Symbol71,
  Type as Type71,
  TypePredicate as TypePredicate71,
} from 'typescript-7.1/sync'
import * as sync71 from 'typescript-7.1/sync'
import {
  DiagnosticCategory,
  JsxEmit,
  ModifierFlags,
  ModuleDetectionKind,
  ModuleKind,
  ModuleResolutionKind,
  NewLineKind,
  ScriptKind,
  ScriptTarget,
} from 'typescript-7.1/sync'
import { expect, expectTypeOf, it } from 'vitest'
import * as ast from '../src/ast'
import * as asyncBridge from '../src/async'
import type {
  Checker,
  Symbol as CheckerSymbol,
  IndexInfo,
  Signature,
  Type,
  TypePredicate,
} from '../src/checker'
import type { CompilerOptions } from '../src/compilerOptions'
import { toConfigJson } from '../src/configJson'
import { latestDefaults } from '../src/latestDefaults'
import * as bridge from '../src/sync'

// The bridge's API follows TypeScript 7.1. These fail after the typescript-7.1 alias is bumped
// to a release that changed it, pointing at what to update.

it('accepts the same compiler option names as TypeScript 7.1', () => {
  expectTypeOf<keyof CompilerOptions>().toEqualTypeOf<keyof RawCompilerOptions>()
})

// The native backend hands out 7.1's own checker objects as the bridge's types. Their node
// types come from the bridge's copy of the AST, which TypeScript does not treat as 7.1's
// own, so the check is that every member the bridge declares exists in 7.1.
it('declares only members that TypeScript 7.1 checker objects have', () => {
  expectTypeOf<Exclude<keyof Checker, keyof Checker71>>().toEqualTypeOf<never>()
  expectTypeOf<Exclude<keyof CheckerSymbol, keyof Symbol71>>().toEqualTypeOf<never>()
  expectTypeOf<Exclude<keyof Type, keyof Type71>>().toEqualTypeOf<never>()
  expectTypeOf<Exclude<keyof Signature, keyof Signature71>>().toEqualTypeOf<never>()
  expectTypeOf<Exclude<keyof IndexInfo, keyof IndexInfo71>>().toEqualTypeOf<never>()
  expectTypeOf<Exclude<keyof TypePredicate, keyof TypePredicate71>>().toEqualTypeOf<never>()
})

// What 7.1 has and the bridge does not. A member that a new 7.1 release adds fails here until the
// bridge has it or it joins the list; a member that the bridge gains has to leave the list.
it('lists the members of TypeScript 7.1 that the bridge lacks', () => {
  expectTypeOf<Exclude<keyof API71, keyof bridge.API>>().toEqualTypeOf<
    | 'printer'
    | 'debug'
    | 'getSymbol'
    | 'batch'
    | 'retainSourceFile'
    | 'transpileModule'
    | 'transpileModuleFromFile'
    | 'transpileDeclaration'
    | 'transpileDeclarationFromFile'
    | 'createSnapshot'
    | 'getCurrentLanguageServerSnapshot'
    | 'createModuleResolver'
    | 'clearSourceFileCache'
    | 'runWithTemporaryFileUpdate'
    | 'getTimingInfo'
    | 'resetTimingInfo'
  >()
  expectTypeOf<Exclude<keyof APIOptions71, keyof bridge.APIOptions>>().toEqualTypeOf<
    'fs' | 'maxResponseBytesPerPage' | 'collectTiming'
  >()
  expectTypeOf<
    Exclude<keyof ParsedCommandLine71, keyof bridge.ParsedCommandLine>
  >().toEqualTypeOf<'buildOptions'>()
  expectTypeOf<Exclude<keyof Project71, keyof bridge.Project>>().toEqualTypeOf<
    'id' | 'dirty' | 'parsedCommandLine' | 'languageService' | 'dispose'
  >()
  expectTypeOf<Exclude<keyof Program71, keyof bridge.Program>>().toEqualTypeOf<
    | 'id'
    | 'getStatistics'
    | 'getResolvedModule'
    | 'getModeForUsageLocation'
    | 'getModeForResolutionAtIndex'
    | 'getResolvedModuleFromModuleSpecifier'
    | 'getResolvedTypeReferenceDirective'
    | 'getResolvedTypeReferenceDirectiveFromTypeReferenceDirective'
    | 'getSourceFileMetadata'
    | 'getSourceFileMetadataByPath'
    | 'emit'
    | 'emitToString'
    | 'getJavaScriptEmit'
    | 'getDeclarationEmit'
  >()
  expectTypeOf<Exclude<keyof Checker71, keyof Checker>>().toEqualTypeOf<'dispose'>()
  expectTypeOf<Exclude<keyof NodeHandle71, keyof bridge.NodeHandle>>().toEqualTypeOf<
    'index' | 'sourceFileId'
  >()
  expectTypeOf<Exclude<keyof Symbol71, keyof CheckerSymbol>>().toEqualTypeOf<'checkFlags'>()
  expectTypeOf<Exclude<keyof Signature71, keyof Signature>>().toEqualTypeOf<
    'typeParameters' | 'parameters' | 'thisParameter' | 'target'
  >()
  expectTypeOf<Exclude<keyof Type71, keyof Type>>().toEqualTypeOf<never>()
  expectTypeOf<Exclude<keyof IndexInfo71, keyof IndexInfo>>().toEqualTypeOf<never>()
  expectTypeOf<Exclude<keyof TypePredicate71, keyof TypePredicate>>().toEqualTypeOf<never>()
})

it('lists the values of TypeScript 7.1 that the bridge does not export', () => {
  const missing = Object.keys(sync71).filter((name) => !(name in bridge) && !(name in ast))
  expect(missing.sort()).toEqual([
    'BuildOrchestrator',
    'Checker',
    'CompletionItemKind',
    'DebugHandlers',
    'EmitFlags',
    'EmitOnly',
    'LanguageService',
    'ModuleResolver',
    'NodeHandle',
    'Printer',
    'Program',
    'Project',
    'RetainedSourceFile',
    'Signature',
    'Snapshot',
    'Symbol',
    'SymbolOwnerKind',
    'all',
    'defer',
    'getSymbol',
    'isRemoteNode',
  ])
})

it('uses the defaults that the TypeScript 7.1 tsconfig schema declares', () => {
  const schemaPath = fileURLToPath(
    new URL('../node_modules/typescript-7.1/schemas/tsconfig.schema.json', import.meta.url),
  )
  const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as {
    definitions: { compilerOptions: { properties: Record<string, { default?: unknown }> } }
  }
  const declared = Object.fromEntries(
    Object.keys(latestDefaults).flatMap((option) => {
      const property = schema.definitions.compilerOptions.properties[option]
      return property?.default === undefined ? [] : [[option, property.default]]
    }),
  )
  // module, moduleResolution and types have no declared default; see latestDefaults.ts.
  expect(Object.keys(declared).length).toBeGreaterThan(0)
  expect(toConfigJson(latestDefaults)).toMatchObject(declared)
})

it('exports the enums of TypeScript 7.1, reverse mapping included', () => {
  const pairs = [
    [bridge.ModifierFlags, ModifierFlags],
    [asyncBridge.ModifierFlags, ModifierFlags],
    [bridge.ScriptKind, ScriptKind],
    [asyncBridge.ScriptKind, ScriptKind],
    [bridge.ModuleKind, ModuleKind],
    [bridge.ModuleResolutionKind, ModuleResolutionKind],
    [bridge.JsxEmit, JsxEmit],
    [bridge.NewLineKind, NewLineKind],
    [bridge.ModuleDetectionKind, ModuleDetectionKind],
    [bridge.DiagnosticCategory, DiagnosticCategory],
    [bridge.CaseSensitivity, CaseSensitivity],
    [asyncBridge.CaseSensitivity, CaseSensitivity],
  ] as const
  for (const [ours, theirs] of pairs) expect({ ...ours }).toEqual({ ...theirs })
  // ES3 and ES5 are kept so that options parsed by TypeScript 6 or older can be expressed.
  expect({ ...bridge.ScriptTarget }).toEqual({
    ...ScriptTarget,
    ES3: 0,
    ES5: 1,
    0: 'ES3',
    1: 'ES5',
  })
})
