import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  isIdentifier,
  isJsxClosingElement,
  isJsxOpeningElement,
  isJsxSelfClosingElement,
  type Node,
  SyntaxKind,
} from '../src/ast'
import {
  API,
  type CheckerFeature,
  type Symbol as CheckerSymbol,
  JsxEmit,
  UnavailableError,
} from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/checker/', import.meta.url))
type Version = '4.9' | '5.9' | '6.0' | '7.0' | '7.1'

const declaredInFixture = (symbol: CheckerSymbol | undefined) =>
  symbol?.declarations.some((declaration) => /checker\.ts$/i.test(declaration.path)) ?? false

/** What the checker says about every identifier of the fixture, method by method. */
const describeFixture = (version: Version) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(['checker.ts'], {})
  const sourceFile = program.getSourceFile('checker.ts')
  if (sourceFile === undefined) throw new Error('checker.ts is not in the program.')
  const { checker } = program.getProject()
  // A method the installed version lacks reports `unavailable`; the others must agree with 7.1.
  const ask = <T>(feature: CheckerFeature, answer: () => T) =>
    api.bridge.capability(feature) === 'unavailable' ? 'unavailable' : answer()

  const identifiers: Node[] = []
  const collect = (node: Node) => {
    if (isIdentifier(node)) identifiers.push(node)
    node.forEachChild(collect)
  }
  collect(sourceFile)

  return identifiers.map((identifier) => {
    const symbol = checker.getSymbolAtLocation(identifier)
    const type = checker.getTypeAtLocation(identifier)
    const signatures = type.getCallSignatures()
    return {
      text: identifier.getText(sourceFile),
      parent: SyntaxKind[identifier.parent.kind],
      symbol: symbol && {
        name: symbol.name,
        flags: symbol.flags,
        declarations: symbol.declarations.map((declaration) => declaration.resolve()?.kind),
        documentation: checker.getDocumentationCommentOfSymbol(symbol),
        string: ask('checker.symbolToString', () => checker.symbolToString(symbol)),
        exportSymbol: checker.getExportSymbolOfSymbol(symbol).name,
      },
      type: {
        string: checker.typeToString(type),
        flags: type.flags,
        apparent: checker.typeToString(type.getApparentType()),
        // Lib types list their members in an order that differs between versions.
        properties: declaredInFixture(type.getSymbol())
          ? type.getProperties().map((property) => property.name)
          : undefined,
        stringIndex: (() => {
          const stringIndex = type.getStringIndexType()
          return stringIndex && checker.typeToString(stringIndex)
        })(),
        baseTypes: checker.getBaseTypes(type).map((base) => checker.typeToString(base)),
        isArray: checker.isArrayType(type),
        isTuple: checker.isTupleType(type),
        nonNullable: checker.typeToString(checker.getNonNullableType(type)),
        widened: checker.typeToString(checker.getWidenedType(type)),
        assignableToString: checker.isTypeAssignableTo(type, checker.getStringType()),
        valueProperty: ask('checker.getTypeOfPropertyOfType', () => {
          const value = checker.getTypeOfPropertyOfType(type, 'value')
          return value && checker.typeToString(value)
        }),
      },
      signatures: signatures.map((signature) => ({
        returns: checker.typeToString(checker.getReturnTypeOfSignature(signature)),
        sameReturn: signature.getReturnType() === checker.getReturnTypeOfSignature(signature),
        parameters: signature.getParameters().map((parameter) => parameter.name),
        rest: signature.hasRestParameter,
        predicate: checker.getTypePredicateOfSignature(signature)?.parameterName,
        string: ask('checker.signatureToString', () => checker.signatureToString(signature)),
      })),
      // Asking twice gives the same objects, as 7.1's checker does.
      identity:
        checker.getTypeAtLocation(identifier) === type &&
        checker.getSymbolAtLocation(identifier) === symbol,
    }
  })
}

const reference = describeFixture('7.1')

describe.each(['4.9', '5.9', '6.0', '7.0'] as const)('TypeScript %s', (version) => {
  it('answers checker questions as TypeScript 7.1 does', () => {
    expect(reference.length).toBeGreaterThan(30)
    const answers = describeFixture(version)
    const comparable = (value: unknown, expected: unknown): unknown =>
      value === 'unavailable'
        ? expected
        : Array.isArray(value)
          ? value.map((item, index) => comparable(item, (expected as unknown[])?.[index]))
          : value !== null && typeof value === 'object'
            ? Object.fromEntries(
                Object.entries(value).map(([key, item]) => [
                  key,
                  comparable(item, (expected as Record<string, unknown>)?.[key]),
                ]),
              )
            : value
    expect(comparable(answers, reference)).toEqual(reference)
  })
})

describe('checker capability', () => {
  it('throws UnavailableError for methods the installed version lacks', () => {
    using api = new API({ cwd: fixture, typescript: 'typescript-7.0' })
    expect(api.bridge.capability('checker.getMergedSymbol')).toBe('unavailable')
    using program = api.createProgram(['checker.ts'], {})
    const { checker } = program.getProject()
    const sourceFile = program.getSourceFile('checker.ts')
    const module = sourceFile && checker.getSymbolAtLocation(sourceFile)
    const [symbol] = module === undefined ? [] : checker.getExportsOfModule(module)
    if (symbol === undefined) throw new Error('checker.ts has no exports.')
    expect(() => checker.getMergedSymbol(symbol)).toThrow(UnavailableError)
  })

  it.each(['4.9', '5.9', '6.0', '7.0'] as const)(
    'answers type.isLiteralType() as TypeScript 7.1 does on TypeScript %s',
    (version) => {
      const dir = mkdtempSync(join(tmpdir(), 'tsb-literal-'))
      try {
        writeFileSync(
          join(dir, 'literals.ts'),
          [
            'export const s = "hi" as const',
            'export const n = 42 as const',
            'export const b = 7n as const',
            'export const t = true as const',
            'export const f = false as const',
            'export declare const big: bigint',
            'export declare const bool: boolean',
            'export declare const str: string',
          ].join('\n'),
        )
        const measure = (v: Version) => {
          using api = new API({ cwd: dir, typescript: `typescript-${v}` })
          using program = api.createProgram(['literals.ts'], {})
          const sourceFile = program.getSourceFile('literals.ts')
          if (sourceFile === undefined) throw new Error('literals.ts is not in the program.')
          const { checker } = program.getProject()
          const mod = checker.getSymbolAtLocation(sourceFile)
          if (mod === undefined) throw new Error('literals.ts has no module symbol.')
          return Object.fromEntries(
            checker
              .getExportsOfModule(mod)
              .map((sym) => [sym.name, checker.getTypeOfSymbol(sym).isLiteralType()]),
          )
        }
        expect(measure(version)).toEqual(measure('7.1'))
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )

  it('makes the checker throw once its program is disposed', () => {
    using api = new API({ cwd: fixture, typescript: 'typescript-5.9' })
    const program = api.createProgram(['checker.ts'], {})
    const { checker } = program.getProject()
    program.dispose()
    expect(() => checker.getAnyType()).toThrow()
  })

  it.each(['5.9', '7.0'] as const)(
    'makes symbols, types and signatures of a disposed program throw too (TypeScript %s)',
    (version) => {
      using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
      const program = api.createProgram(['checker.ts'], {})
      const { checker } = program.getProject()
      const sourceFile = program.getSourceFile('checker.ts')
      if (sourceFile === undefined) throw new Error('checker.ts is not in the program.')
      const mod = checker.getSymbolAtLocation(sourceFile)
      if (mod === undefined) throw new Error('checker.ts has no module symbol.')
      const joinSymbol = checker.getExportsOfModule(mod).find((sym) => sym.name === 'join')
      if (joinSymbol === undefined) throw new Error('join is not exported.')
      const type = checker.getTypeOfSymbol(joinSymbol)
      const [signature] = type.getCallSignatures()
      if (signature === undefined) throw new Error('join has no call signature.')
      program.dispose()
      const message = 'This program has been disposed.'
      expect(() => type.getProperties()).toThrow(message)
      expect(() => joinSymbol.getExports()).toThrow(message)
      expect(() => signature.getReturnType()).toThrow(message)
    },
  )

  it.each(['4.9', '5.9', '6.0', '7.0', '7.1'] as const)(
    'keeps the declarations of a disposed program readable (TypeScript %s)',
    (version) => {
      using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
      const program = api.createProgram(['checker.ts'], {})
      const { checker } = program.getProject()
      const sourceFile = program.getSourceFile('checker.ts')
      const module = sourceFile && checker.getSymbolAtLocation(sourceFile)
      const symbol = module && checker.getMemberInModuleExports(module, 'join')
      const [signature] = symbol ? checker.getTypeOfSymbol(symbol).getCallSignatures() : []
      if (symbol === undefined || signature === undefined) throw new Error('join is not exported.')
      program.dispose()
      const handles = [...symbol.declarations, symbol.valueDeclaration, signature.declaration]
      expect(handles.map((handle) => handle?.kind)).toEqual(
        Array(3).fill(SyntaxKind.FunctionDeclaration),
      )
      // 7.1 answers from its cache when it already has the file, and otherwise fails in its own words.
      if (version === '7.1') return
      for (const handle of handles)
        expect(() => handle?.resolve()).toThrow('This program has been disposed.')
    },
  )
})

describe.each(['4.9', '5.9', '6.0', '7.0', '7.1'] as const)(
  'source file TypeScript %s',
  (version) => {
    it('returns the module type for an external source file', () => {
      using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
      using program = api.createProgram(['checker.ts'], {})
      const sourceFile = program.getSourceFile('checker.ts')
      if (sourceFile === undefined) throw new Error('checker.ts is not in the program.')
      const { checker } = program.getProject()
      const type = checker.getTypeAtLocation(sourceFile)
      const symbol = checker.getSymbolAtLocation(sourceFile)
      expect(symbol).toBeDefined()
      expect(type.getSymbol()).toBe(symbol)
      expect(
        type
          .getProperties()
          .map((property) => property.name)
          .sort(),
      ).toEqual([
        'Base',
        'Color',
        'Counter',
        'Derived',
        'box',
        'boxed',
        'counter',
        'green',
        'isText',
        'join',
        'joined',
        'literal',
        'numbers',
        'optional',
        'pair',
      ])
      expect(checker.typeToString(type)).toMatch(/^typeof import\(.*checker"\)$/)
      expect(checker.getTypeAtLocation(sourceFile)).toBe(type)
    })
    it('returns a type for a script source file', () => {
      using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
      using program = api.createProgram(['script.ts'], {})
      const sourceFile = program.getSourceFile('script.ts')
      if (sourceFile === undefined) throw new Error('script.ts is not in the program.')
      const { checker } = program.getProject()
      const type = checker.getTypeAtLocation(sourceFile)
      expect(checker.typeToString(type)).toBe('any')
      expect(type.getSymbol()).toBeUndefined()
      expect(type.getProperties()).toEqual([])
    })
  },
)

describe.each(['4.9', '5.0', '5.9', '6.0', '7.1'] as const)(
  'literal predicates (TypeScript %s)',
  (version) => {
    it('recognizes boolean literals without treating boolean as a literal', () => {
      using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
      using program = api.createProgram(['checker.ts'], {})
      const { checker } = program.getProject()
      expect([
        checker.getTrueType().isLiteralType(),
        checker.getFalseType().isLiteralType(),
      ]).toEqual([true, true])
      expect(checker.getBooleanType().isLiteralType()).toBe(false)
      if (api.bridge.capability('checker.getStringLiteralType') !== 'unavailable') {
        expect(checker.getStringLiteralType('example').isLiteralType()).toBe(true)
      }
      if (api.bridge.capability('checker.getNumberLiteralType') !== 'unavailable') {
        expect(checker.getNumberLiteralType(42).isLiteralType()).toBe(true)
      }
      expect(checker.getStringType().isLiteralType()).toBe(false)
      expect(checker.getNumberType().isLiteralType()).toBe(false)
    })
  },
)

describe.each(['4.9', '5.0', '5.9', '6.0', '7.0', '7.1'] as const)(
  'private member names (TypeScript %s)',
  (version) => {
    it('names a #private member by its source text, not its mangled internal name', () => {
      const dir = mkdtempSync(join(tmpdir(), 'tsb-private-'))
      try {
        writeFileSync(join(dir, 'checker.ts'), 'class Private {\n  #p = 2\n}\n')
        using api = new API({ cwd: dir, typescript: `typescript-${version}` })
        using program = api.createProgram(['checker.ts'], {})
        const sourceFile = program.getSourceFile('checker.ts')
        if (sourceFile === undefined) throw new Error('checker.ts is not in the program.')
        const { checker } = program.getProject()
        const privateNames: Node[] = []
        const collect = (node: Node) => {
          if (node.kind === SyntaxKind.PrivateIdentifier) privateNames.push(node)
          node.forEachChild(collect)
        }
        collect(sourceFile)
        expect(privateNames.map((node) => node.getText(sourceFile))).toEqual(['#p'])
        const symbol = checker.getSymbolAtLocation(privateNames[0])
        expect(symbol?.name).toBe('#p')
        const classSymbol = symbol?.getParent()
        if (classSymbol === undefined) throw new Error('#p has no class symbol.')
        const instanceType = checker.getDeclaredTypeOfSymbol(classSymbol)
        expect(instanceType.getProperties().map((property) => property.name)).toEqual(['#p'])
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })

    it('keeps a string-literal property whose name looks mangled', () => {
      const dir = mkdtempSync(join(tmpdir(), 'tsb-private-'))
      try {
        writeFileSync(join(dir, 'checker.ts'), "class Literal {\n  '__#1@x' = 1\n}\n")
        using api = new API({ cwd: dir, typescript: `typescript-${version}` })
        using program = api.createProgram(['checker.ts'], {})
        const sourceFile = program.getSourceFile('checker.ts')
        if (sourceFile === undefined) throw new Error('checker.ts is not in the program.')
        const { checker } = program.getProject()
        const names: Node[] = []
        const collect = (node: Node) => {
          if (node.kind === SyntaxKind.StringLiteral) names.push(node)
          node.forEachChild(collect)
        }
        collect(sourceFile)
        const symbol = checker.getSymbolAtLocation(names[0])
        const classSymbol = symbol?.getParent()
        if (classSymbol === undefined) throw new Error('the property has no class symbol.')
        const instanceType = checker.getDeclaredTypeOfSymbol(classSymbol)
        expect(instanceType.getProperties().map((property) => property.name)).toEqual(['__#1@x'])
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })
  },
)

// JavaScript with JSDoc types, checkJs and CommonJS exports (part of #92).
// Identifiers are matched by position, not index: 7.1 creates type nodes
// from JSDoc that 4.9 to 6.0 lack (#52), so the counts differ.
const jsdocFixture = fileURLToPath(new URL('fixtures/jsdoc/', import.meta.url))

const describeJsdoc = (version: Version) => {
  using api = new API({ cwd: jsdocFixture, typescript: `typescript-${version}` })
  const { fileNames, options } = api.parseConfigFile('tsconfig.json')
  using program = api.createProgram(fileNames, options)
  const sourceFile = program.getSourceFile('index.js')
  if (sourceFile === undefined) throw new Error('index.js is not in the program.')
  const { checker } = program.getProject()
  const identifiers: Node[] = []
  const collect = (node: Node) => {
    if (isIdentifier(node)) identifiers.push(node)
    node.forEachChild(collect)
  }
  collect(sourceFile)
  return {
    approximations: api.bridge.approximationsOf(program),
    // #118: a CommonJS file has no module symbol on 4.9 to 6.0, and its
    // type is any; 7.0 and 7.1 answer the module symbol and its type.
    moduleSymbol: checker.getSymbolAtLocation(sourceFile)?.name,
    moduleType: checker.typeToString(checker.getTypeAtLocation(sourceFile)),
    diagnostics: [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics()].map(
      ({ code, startPosition }) => ({
        code,
        line: startPosition?.line,
        character: startPosition?.character,
      }),
    ),
    identifiers: identifiers
      .map((identifier) => ({
        pos: identifier.pos,
        end: identifier.end,
        text: identifier.getText(sourceFile),
        parent: SyntaxKind[identifier.parent.kind],
        symbol: checker.getSymbolAtLocation(identifier)?.name,
        type: checker.typeToString(checker.getTypeAtLocation(identifier)),
      }))
      .sort((a, b) => a.pos - b.pos || a.end - b.end),
  }
}

const jsdocReference = describeJsdoc('7.1')

describe.each(['4.9', '5.9', '6.0', '7.0'] as const)('JSDoc TypeScript %s', (version) => {
  it('answers checker questions as TypeScript 7.1 does, by position', () => {
    const actual = describeJsdoc(version)
    expect(actual.approximations).toEqual([])
    expect(actual.diagnostics).toEqual(jsdocReference.diagnostics)
    expect(jsdocReference.diagnostics).toEqual([{ code: 2322, line: 40, character: 6 }])

    const classic = version !== '7.0'
    // #118, as recorded above.
    if (classic) {
      expect(actual.moduleSymbol).toBeUndefined()
      expect(actual.moduleType).toBe('any')
    } else {
      expect(actual.moduleSymbol).toBe(jsdocReference.moduleSymbol)
      expect(actual.moduleType).toBe(jsdocReference.moduleType)
    }

    const referenceByPosition = new Map(
      jsdocReference.identifiers.map((row) => [`${row.pos}-${row.end}`, row]),
    )
    const actualPositions = new Set(actual.identifiers.map((row) => `${row.pos}-${row.end}`))
    // #52: identifiers inside the type nodes 7.1 creates from JSDoc exist
    // only on 7.0 and 7.1.
    const onlyInReference = jsdocReference.identifiers.filter(
      (row) => !actualPositions.has(`${row.pos}-${row.end}`),
    )
    expect(onlyInReference.map((row) => row.text)).toEqual(
      classic
        ? ['Point', 'x', 'y', 'Mapper', 'value', 'T', 'T', 'T', 'Point', 'Point', 'Mapper', 'Point']
        : [],
    )
    for (const row of actual.identifiers) {
      const expected = referenceByPosition.get(`${row.pos}-${row.end}`)
      if (expected === undefined) throw new Error(`Unexpected identifier ${row.text}.`)
      // #118: `module` and `exports` are typed through the missing module
      // symbol on 4.9 to 6.0, so their type strings differ.
      const typeDiffers = classic && (row.text === 'module' || row.text === 'exports')
      expect({ ...row, type: typeDiffers ? expected.type : row.type }).toEqual(expected)
    }
  })
})

// JSX tag names across jsx modes (part of #92, regression guard for #172).
// Tag names are matched by start/end position, not index, covering components,
// intrinsic elements (including hyphenated names), and closing tags.
const jsxFixture = fileURLToPath(new URL('fixtures/jsx/', import.meta.url))
const jsxModes = [
  ['preserve', JsxEmit.Preserve],
  ['react', JsxEmit.React],
  ['react-jsx', JsxEmit.ReactJSX],
] as const

const describeJsx = (version: Version, jsx: JsxEmit) => {
  using api = new API({ cwd: jsxFixture, typescript: `typescript-${version}` })
  const { fileNames, options } = api.parseConfigFile('tsconfig.json')
  using program = api.createProgram(fileNames, { ...options, jsx })
  const sourceFile = program.getSourceFile('index.tsx')
  if (sourceFile === undefined) throw new Error('index.tsx is not in the program.')
  const approximations = api.bridge.approximationsOf(program)
  const syntacticDiagnostics = program.getSyntacticDiagnostics().map(({ code, startPosition }) => ({
    code,
    line: startPosition?.line,
    character: startPosition?.character,
  }))
  // Read semantic diagnostics before querying getTypeAtLocation on intrinsic JSX tags:
  // on classic TypeScript 4.9 to 6.0, calling getTypeAtLocation on an intrinsic tag name
  // caches a spurious TS2304 diagnostic on the tag identifier.
  const semanticDiagnostics = program.getSemanticDiagnostics().map(({ code, startPosition }) => ({
    code,
    line: startPosition?.line,
    character: startPosition?.character,
  }))
  const { checker } = program.getProject()
  const entries: Array<{ elementKind: string; tagName: Node }> = []
  const collect = (node: Node) => {
    if (isJsxOpeningElement(node) || isJsxClosingElement(node) || isJsxSelfClosingElement(node)) {
      entries.push({ elementKind: SyntaxKind[node.kind], tagName: node.tagName })
    }
    node.forEachChild(collect)
  }
  collect(sourceFile)
  return {
    approximations,
    syntacticDiagnostics,
    semanticDiagnostics,
    tags: entries
      .map(({ elementKind, tagName }) => {
        const symbol = checker.getSymbolAtLocation(tagName)
        const type = checker.getTypeAtLocation(tagName)
        const references =
          symbol === undefined
            ? undefined
            : checker
                .getReferencesToSymbolInFile('index.tsx', symbol)
                .map((handle) => {
                  const target = handle.resolve()
                  if (target === undefined) {
                    return { kind: 'unresolved', start: -1, end: -1, text: '' }
                  }
                  return {
                    kind: SyntaxKind[target.kind],
                    start: target.getStart(sourceFile),
                    end: target.getEnd(),
                    text: target.getText(sourceFile),
                  }
                })
                .sort((a, b) => a.start - b.start || a.end - b.end)
        return {
          start: tagName.getStart(sourceFile),
          end: tagName.getEnd(),
          text: tagName.getText(sourceFile),
          elementKind,
          tagKind: SyntaxKind[tagName.kind],
          symbol:
            symbol === undefined
              ? undefined
              : {
                  name: symbol.name,
                  flags: symbol.flags,
                  declarations: symbol.declarations.map(
                    (declaration) => SyntaxKind[declaration.kind],
                  ),
                },
          type: {
            string: checker.typeToString(type),
            flags: type.flags,
          },
          references,
        }
      })
      .sort((a, b) => a.start - b.start || a.end - b.end),
  }
}

const jsxReferences = new Map(jsxModes.map(([mode, jsx]) => [mode, describeJsx('7.1', jsx)]))

describe.each(jsxModes)('JSX (%s)', (mode, jsx) => {
  const reference = jsxReferences.get(mode)
  if (reference === undefined) throw new Error(`Missing 7.1 JSX reference for ${mode}.`)

  it('collects component, intrinsic, and closing JSX tag names on TypeScript 7.1', () => {
    expect(reference.approximations).toEqual([])
    expect(reference.syntacticDiagnostics).toEqual([])
    expect(reference.tags.length).toBeGreaterThanOrEqual(20)
    expect(
      reference.tags.filter((row) => row.elementKind === 'JsxClosingElement').length,
    ).toBeGreaterThanOrEqual(6)
    expect(reference.tags.every((row) => row.symbol !== undefined)).toBe(true)
    expect(
      reference.tags.every((row) => row.references?.every((ref) => ref.kind !== 'unresolved')),
    ).toBe(true)
  })

  describe.each(['4.9', '5.9', '6.0', '7.0'] as const)('TypeScript %s', (version) => {
    it('matches TypeScript 7.1 on JSX tag symbols, types, and references by position', () => {
      const actual = describeJsx(version, jsx)
      expect(actual.approximations).toEqual([])
      expect(actual.syntacticDiagnostics).toEqual([])
      // Without @types/react, react-jsx reports missing react/jsx-runtime (TS2307 on 4.9, TS2875 on 5.9+).
      if (mode !== 'react-jsx') {
        expect(actual.semanticDiagnostics).toEqual(reference.semanticDiagnostics)
        expect(reference.semanticDiagnostics).toEqual([])
      }

      const referenceByPosition = new Map(
        reference.tags.map((row) => [`${row.start}-${row.end}`, row]),
      )
      const actualPositions = new Set(actual.tags.map((row) => `${row.start}-${row.end}`))
      const missingInActual = reference.tags.filter(
        (row) => !actualPositions.has(`${row.start}-${row.end}`),
      )
      expect(missingInActual).toEqual([])
      expect(actual.tags.length).toBe(reference.tags.length)
      for (const row of actual.tags) {
        const expected = referenceByPosition.get(`${row.start}-${row.end}`)
        if (expected === undefined) throw new Error(`Unexpected JSX tag ${row.text}.`)
        expect(row).toEqual(expected)
      }
    })
  })
})
