import { fileURLToPath } from 'node:url'
import * as typescript71 from 'typescript-7.1/sync'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { isTypeReferenceNode, type Node } from '../src/ast'
import * as asyncBridge from '../src/async'
import * as bridge from '../src/sync'
import { API, type Type, UnavailableError } from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/typeMembers/', import.meta.url))

const present = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`The fixture has no ${what}.`)
  return value
}

/** Calls `use` with the types of the fixture's exports and of the parameters of `generic`. */
const withTypes = <T>(
  version: string,
  use: (types: ReadonlyMap<string, Type>, textOf: (type: Type) => string) => T,
) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(['types.ts'], { types: [] })
  const { checker } = program.getProject()
  const sourceFile = present(program.getSourceFile('types.ts'), 'types.ts')
  const module = present(checker.getSymbolAtLocation(sourceFile), 'module symbol')
  const exported = checker.getExportsOfModule(module)
  const generic = present(
    exported.find(({ name }) => name === 'generic'),
    'generic',
  )
  const [signature] = checker.getTypeOfSymbol(generic).getCallSignatures()
  const parameters = present(signature, 'signature of generic').getParameters()
  const types = new Map(
    [...exported, ...parameters].map((symbol) => [symbol.name, checker.getTypeOfSymbol(symbol)]),
  )
  for (const symbol of exported.filter(({ name }) => name === 'Holder' || name === 'Shape'))
    types.set(`declared ${symbol.name}`, checker.getDeclaredTypeOfSymbol(symbol))
  for (const [name, type] of [...types])
    if (type.isTupleType()) types.set(`target of ${name}`, type.getTarget())
  // Only the type arguments in the true branch of a conditional type are substitution types.
  const visit = (node: Node) => {
    if (isTypeReferenceNode(node) && node.getText() === 'Uppercase<T>' && node.typeArguments?.[0])
      types.set('narrowed argument', checker.getTypeFromTypeNode(node.typeArguments[0]))
    node.forEachChild(visit)
  }
  visit(sourceFile)
  return use(types, (type) => checker.typeToString(type))
}

const typeTests = [
  'isUnionType',
  'isIntersectionType',
  'isTemplateLiteralType',
  'isObjectType',
  'isIntrinsicType',
  'isErrorType',
  'isLiteralType',
  'isStringLiteralType',
  'isNumberLiteralType',
  'isBigIntLiteralType',
  'isBooleanLiteralType',
  'isUniqueESSymbolType',
  'isTypeReference',
  'isTupleType',
  'isTupleTypeTarget',
  'isClassOrInterface',
  'isMappedType',
  'isTypeParameter',
  'isIndexType',
  'isIndexedAccessType',
  'isConditionalType',
  'isSubstitutionType',
  'isStringMappingType',
] as const satisfies readonly (keyof Type)[]

const testsOf = (version: string) =>
  withTypes(version, (types) =>
    Object.fromEntries(
      [...types].map(([name, type]) => [name, typeTests.filter((test) => type[test]())]),
    ),
  )

type Guards = Readonly<Record<string, (type: Type) => boolean>>
const guards71 = typescript71 as unknown as Guards
// `isRemoteNode` is about nodes.
const guardNames = Object.keys(typescript71).filter(
  (name) => /^is[A-Z]/.test(name) && name !== 'isRemoteNode',
)
const guardAnswers = (version: string, guards: Guards) =>
  withTypes(version, (types) =>
    Object.fromEntries(
      [...types].map(([name, type]) => [name, guardNames.filter((guard) => guards[guard]?.(type))]),
    ),
  )

const partsOf = (version: string) =>
  withTypes(version, (types, textOf) =>
    Object.fromEntries(
      [...types].map(([name, type]) => {
        if (type.isTemplateLiteralType())
          return [name, { texts: type.texts, types: type.getTypes().map(textOf) }]
        if (type.isIndexType() || type.isStringMappingType())
          return [name, { target: textOf(type.getTarget()) }]
        if (type.isUnionType() || type.isIntersectionType()) {
          return [name, type.getTypes().map(textOf)]
        }
        return [name, (type as Partial<{ getTypes: () => unknown }>).getTypes?.()]
      }),
    ),
  )

const originsOf = (version: string) =>
  withTypes(version, (types, textOf) =>
    Object.fromEntries(
      [...types].flatMap(([name, type]) => {
        if (!type.isUnionType()) return []
        const origin = type.getOrigin()
        return [[name, origin && textOf(origin)]]
      }),
    ),
  )

const expectedTests = testsOf('7.1')
const expectedParts = partsOf('7.1')
const expectedGuardAnswers = guardAnswers('7.1', guards71)
const expectedOrigins = originsOf('7.1')

describe.each(['4.9', '5.0', '5.9', '6.0', '7.0'])('Type on TypeScript %s', (version) => {
  it('tells the kinds of types apart as TypeScript 7.1 does', () => {
    expect(testsOf(version)).toEqual(expectedTests)
  })

  it('exports guard functions that answer as those of TypeScript 7.1 do', () => {
    expect(guardAnswers(version, bridge as unknown as Guards)).toEqual(expectedGuardAnswers)
  })

  it('lists the types a type is made of as TypeScript 7.1 does', () => {
    // Versions before 6.0 order the members of a union differently.
    const comparable = ['6.0', '7.0'].includes(version)
      ? (parts: Record<string, unknown>) => parts
      : (parts: Record<string, unknown>) =>
          Object.fromEntries(
            Object.entries(parts).map(([name, members]) => [
              name,
              Array.isArray(members) ? [...members].sort() : members,
            ]),
          )
    expect(comparable(partsOf(version))).toEqual(comparable(expectedParts))
  })

  it('returns the same object for a member each time', () => {
    withTypes(version, (types) => {
      const union = present(types.get('union'), 'union')
      if (!union.isUnionType()) throw new Error('union is not a union.')
      expect(union.getTypes()[0]).toBe(union.getTypes()[0])
    })
  })

  if (version === '7.0') {
    it('reports that the origin of a union is unavailable', () => {
      expect(() => originsOf(version)).toThrow(UnavailableError)
    })
  } else {
    it('answers the origin of a union as TypeScript 7.1 does', () => {
      expect(originsOf(version)).toEqual(expectedOrigins)
    })
  }
})

it('exports every type guard function of TypeScript 7.1 from both entries', () => {
  expect(guardNames).toContain('isUnionType')
  expect(Object.keys(bridge)).toEqual(expect.arrayContaining(guardNames))
  expect(Object.keys(asyncBridge)).toEqual(expect.arrayContaining(guardNames))
  // Every guard has to be true for some type of the fixture, or its answers prove nothing.
  expect(new Set(Object.values(expectedGuardAnswers).flat())).toEqual(new Set(guardNames))
  expect(guardAnswers('7.1', bridge as unknown as Guards)).toEqual(expectedGuardAnswers)
})

it('narrows the types that a guard function filters', () => {
  const types: readonly Type[] = []
  expectTypeOf(types.filter(bridge.isTupleType)).toEqualTypeOf<bridge.TupleTypeReference[]>()
})
