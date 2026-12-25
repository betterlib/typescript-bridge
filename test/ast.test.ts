import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { API } from '../src/sync'
import { childProperties } from '../src/typescript71/dist/api/node/protocol.generated.js'
import type { Node, SourceFile } from '../src/typescript71/dist/ast/ast'
import { NodeFlags } from '../src/typescript71/enums/nodeFlags.js'
import { SyntaxKind } from '../src/typescript71/enums/syntaxKind.js'

const fixture = fileURLToPath(new URL('fixtures/ast/', import.meta.url))
const olderVersions = ['4.9', '5.9', '6.0', '7.0'] as const

const dataProperties = [
  'text',
  'rawText',
  'operator',
  'token',
  'keyword',
  'keywordToken',
  'phaseModifier',
  'templateFlags',
  'tokenFlags',
  'isTypeOnly',
  'isTypeOf',
  'isExportEquals',
  'multiLine',
  'isArrayType',
  'isBracketed',
  'isNameFirst',
  'containsOnlyTriviaWhiteSpaces',
  'modifierFlags',
] as const

type Shape = { [key: string]: unknown }

// 7.1 answers these for every node from a shared bit, so they only mean something on
// the kinds that declare them.
const booleanOwners: Partial<Record<(typeof dataProperties)[number], readonly SyntaxKind[]>> = {
  isTypeOnly: [
    SyntaxKind.ImportEqualsDeclaration,
    SyntaxKind.ImportSpecifier,
    SyntaxKind.ExportDeclaration,
    SyntaxKind.ExportSpecifier,
  ],
  isTypeOf: [SyntaxKind.ImportType],
  isExportEquals: [SyntaxKind.ExportAssignment],
  multiLine: [
    SyntaxKind.Block,
    SyntaxKind.ObjectLiteralExpression,
    SyntaxKind.ArrayLiteralExpression,
  ],
  isArrayType: [SyntaxKind.JSDocTypeLiteral],
  isBracketed: [SyntaxKind.JSDocParameterTag, SyntaxKind.JSDocPropertyTag],
  isNameFirst: [SyntaxKind.JSDocParameterTag, SyntaxKind.JSDocPropertyTag],
  containsOnlyTriviaWhiteSpaces: [SyntaxKind.JsxText],
}

// Writes a node as plain data, with enum values by name so differences read clearly.
const shapeOf = (node: Node): Shape => {
  const record = node as unknown as Record<string, unknown>
  const children = Object.fromEntries(
    (childProperties[node.kind] ?? []).flatMap((property) => {
      const value = property === undefined ? undefined : record[property]
      if (value === undefined) return []
      return [
        [
          property,
          Array.isArray(value)
            ? Array.from(value as readonly Node[], shapeOf)
            : shapeOf(value as Node),
        ],
      ]
    }),
  )
  const data = Object.fromEntries(
    dataProperties.flatMap((property) => {
      if (booleanOwners[property]?.includes(node.kind) === false) return []
      const value = record[property]
      if (value === undefined || value === false || value === 0) return []
      return [[property, value]]
    }),
  )
  return {
    kind: SyntaxKind[node.kind],
    range: `${node.pos}-${node.end}`,
    ...data,
    ...children,
  }
}

const sourceFileOf = (version: string) => {
  const api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  const program = api.createProgram(['syntax.ts'], { noLib: true })
  const sourceFile = program.getSourceFile('syntax.ts') as SourceFile
  return { api, program, sourceFile }
}

// The 7.1 summary is the same for every older version, so it is
// measured once per file instead of once per version.
const propertyTagsCache = new Map<string, unknown>()
const expectedPropertyTags = <T>(file: string, measure: () => T): T => {
  const cached = propertyTagsCache.get(file) as T | undefined
  if (cached !== undefined) return cached
  const measured = measure()
  propertyTagsCache.set(file, measured)
  return measured
}

describe.each(olderVersions)('TypeScript %s', (version) => {
  it('presents the same syntax tree as TypeScript 7.1', () => {
    const expected = sourceFileOf('7.1')
    const actual = sourceFileOf(version)
    try {
      expect(shapeOf(actual.sourceFile)).toEqual(shapeOf(expected.sourceFile))
    } finally {
      expected.api.close()
      actual.api.close()
    }
  })

  it('returns ambientModuleNames as strings without crashing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tsb-ambient-'))
    try {
      writeFileSync(
        join(dir, 'ambient.d.ts'),
        'declare module "my-ambient" { export const x: number }\n',
      )
      using expectedApi = new API({ cwd: dir, typescript: 'typescript-7.1' })
      using expectedProgram = expectedApi.createProgram(['ambient.d.ts'], { noLib: true })
      const expectedFile = expectedProgram.getSourceFile('ambient.d.ts') as SourceFile

      using actualApi = new API({ cwd: dir, typescript: `typescript-${version}` })
      using actualProgram = actualApi.createProgram(['ambient.d.ts'], { noLib: true })
      const actualFile = actualProgram.getSourceFile('ambient.d.ts') as SourceFile

      expect(actualFile.ambientModuleNames).toEqual(expectedFile.ambientModuleNames)
      expect(actualFile.ambientModuleNames).toEqual(['my-ambient'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reaches the property tags of a JSDoc type literal', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tsb-jsdoc-property-tags-'))
    try {
      const source = [
        '/**',
        ' * @typedef {Object} Point',
        ' * @property {number} x',
        ' * @property {string} y',
        ' */',
        'export const point = { x: 1, y: "a" }',
        '',
      ].join('\n')
      writeFileSync(join(dir, 'jsdoc.ts'), source)
      writeFileSync(join(dir, 'jsdoc.js'), source)
      const summaryOf = (version: string, file: string) => {
        using api = new API({ cwd: dir, typescript: `typescript-${version}` })
        using program = api.createProgram([file], { noLib: true, allowJs: true })
        const sourceFile = program.getSourceFile(file) as SourceFile
        const tags = sourceFile.statements.flatMap((statement) =>
          (statement.jsDoc ?? []).flatMap((doc) => doc.getChildren()),
        )
        const typedef = tags.find((tag) => tag.kind === SyntaxKind.JSDocTypedefTag)
        const typeLiteral = typedef
          ?.getChildren()
          .find((child) => child.kind === SyntaxKind.JSDocTypeLiteral)
        if (typeLiteral === undefined) throw new Error('no JSDoc type literal')
        const describeTag = (tag: Node) => {
          const { name, typeExpression } = tag as unknown as {
            name?: Node
            typeExpression?: Node
          }
          return `${name?.getText()}: ${typeExpression?.getText()}`
        }
        const visited: string[] = []
        typeLiteral.forEachChild((child) => {
          visited.push(describeTag(child))
          return undefined
        })
        const record = typeLiteral as unknown as Record<string, unknown>
        const direct = record.jsdocPropertyTags
        return {
          children: typeLiteral.getChildren().map(describeTag),
          visited,
          childCount: typeLiteral.getChildCount(),
          childAt: [0, 1].map((index) =>
            index < typeLiteral.getChildCount()
              ? describeTag(typeLiteral.getChildAt(index))
              : undefined,
          ),
          direct: Array.isArray(direct)
            ? direct.map((tag) => describeTag(tag as Node))
            : direct === undefined
              ? undefined
              : [describeTag(direct as Node)],
          classicName: record.jsDocPropertyTags,
        }
      }
      for (const file of ['jsdoc.ts', 'jsdoc.js']) {
        const expected = expectedPropertyTags(file, () => summaryOf('7.1', file))
        const actual = summaryOf(version, file)
        expect(expected.children).toEqual(['x: {number}', 'y: {string}'])
        expect(actual.children).toEqual(expected.children)
        expect(actual.visited).toEqual(expected.visited)
        expect(actual.childCount).toBe(expected.childCount)
        expect(actual.childAt).toEqual(expected.childAt)
        // 7.1 declares jsdocPropertyTags as an array of tags, but
        // reading it there returns only the first tag; older versions
        // return both, as declared.
        expect(actual.direct).toEqual(expected.children)
        expect(actual.classicName).toBeUndefined()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('visits JSDoc parameter and property tag children in TypeScript 7.1 source order', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tsb-jsdoc-order-'))
    try {
      writeFileSync(
        join(dir, 'jsdoc.ts'),
        [
          '/**',
          ' * @typedef {Object} Point',
          ' * @property {number} x type first',
          ' * @property y {number} name first',
          ' */',
          'export const point = { x: 1, y: 2 }',
          '/**',
          ' * @typedef {Object} Named',
          ' * @property z {number} name first',
          ' */',
          'export const named = { z: 3 }',
          '/**',
          ' * @param {string} a see {@link f}',
          ' * @param b {number} name first',
          ' */',
          'export function f(a: string, b: number) { return [a, b] }',
          '',
        ].join('\n'),
      )
      const ordersOf = (targetVersion: string) => {
        using api = new API({ cwd: dir, typescript: `typescript-${targetVersion}` })
        using program = api.createProgram(['jsdoc.ts'], { noLib: true })
        const sourceFile = program.getSourceFile('jsdoc.ts') as SourceFile
        const tags = sourceFile.statements.flatMap((statement) =>
          (statement.jsDoc ?? []).flatMap((doc) => doc.getChildren()),
        )
        const orderOf = (tag: Node) => {
          const forEach: string[] = []
          tag.forEachChild((child) => {
            forEach.push(SyntaxKind[child.kind])
          })
          return { forEach, getChildren: tag.getChildren().map((child) => SyntaxKind[child.kind]) }
        }
        const propertyTags = tags
          .filter((tag) => tag.kind === SyntaxKind.JSDocTypedefTag)
          .flatMap((typedef) =>
            typedef
              .getChildren()
              .filter((child) => child.kind === SyntaxKind.JSDocTypeLiteral)
              .flatMap((typeLiteral) => typeLiteral.getChildren()),
          )
          .filter((tag) => tag.kind === SyntaxKind.JSDocPropertyTag)
        return {
          parameter: tags.filter((tag) => tag.kind === SyntaxKind.JSDocParameterTag).map(orderOf),
          property: propertyTags.map(orderOf),
        }
      }
      const actual = ordersOf(version)
      const expected = ordersOf('7.1')
      expect(actual.parameter).toHaveLength(2)
      expect(expected.parameter).toHaveLength(2)
      expect(actual.parameter).toEqual(expected.parameter)
      expect(actual.parameter.flatMap((order) => order.forEach)).toContain('JSDocLink')
      expect(expected.property).toHaveLength(3)
      expect(actual.property).toHaveLength(3)
      expect(actual.property).toEqual(expected.property)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reaches every parameter tag of a JSDoc type literal', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tsb-jsdoc-parameter-tags-'))
    try {
      const source = [
        '/**',
        ' * @param {Object} q',
        ' * @param {number} q.a',
        ' * @param {string} q.b',
        ' */',
        'function f(q) {}',
        '',
      ].join('\n')
      writeFileSync(join(dir, 'jsdoc.js'), source)
      const summaryOf = (version: string) => {
        using api = new API({ cwd: dir, typescript: `typescript-${version}` })
        using program = api.createProgram(['jsdoc.js'], { noLib: true, allowJs: true })
        const sourceFile = program.getSourceFile('jsdoc.js') as SourceFile
        const tags = sourceFile.statements.flatMap((statement) =>
          (statement.jsDoc ?? []).flatMap((doc) => doc.getChildren()),
        )
        const typeLiteral = tags
          .flatMap((tag) => tag.getChildren())
          .flatMap((child) => child.getChildren())
          .find((child) => child.kind === SyntaxKind.JSDocTypeLiteral)
        if (typeLiteral === undefined) throw new Error('no JSDoc type literal')
        const visited: string[] = []
        typeLiteral.forEachChild((child) => {
          visited.push(child.getText().split('\n')[0] as string)
          return undefined
        })
        return {
          children: typeLiteral
            .getChildren()
            .map((child) => child.getText().split('\n')[0] as string),
          visited,
        }
      }
      const expected = summaryOf('7.1')
      expect(expected.children).toHaveLength(2)
      expect(summaryOf(version)).toEqual(expected)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('holds the class of JSDoc implements and extends tags as a type reference', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tsb-jsdoc-class-name-'))
    try {
      const source = [
        '/**',
        ' * @implements {Shape}',
        ' * @extends {ns.Base<string>}',
        ' * @augments {Other}',
        ' */',
        'class Impl {}',
        '',
      ].join('\n')
      writeFileSync(join(dir, 'jsdoc.js'), source)
      const summaryOf = (version: string) => {
        using api = new API({ cwd: dir, typescript: `typescript-${version}` })
        using program = api.createProgram(['jsdoc.js'], { noLib: true, allowJs: true })
        const sourceFile = program.getSourceFile('jsdoc.js') as SourceFile
        const tags = sourceFile.statements.flatMap((statement) =>
          (statement.jsDoc ?? []).flatMap((doc) => doc.getChildren()),
        )
        return tags.map((tag) => {
          const { className } = tag as unknown as {
            className?: Node & {
              typeName?: Node
              typeArguments?: readonly Node[]
            }
          }
          return {
            tag: SyntaxKind[tag.kind],
            children: tag.getChildren().map((child) => SyntaxKind[child.kind]),
            className: className && SyntaxKind[className.kind],
            typeName:
              className?.typeName &&
              `${SyntaxKind[className.typeName.kind]} ${className.typeName.getText()}`,
            typeArguments: className?.typeArguments?.map((each) => each.getText()),
            range: className && `${className.pos}-${className.end}`,
          }
        })
      }
      const expected = summaryOf('7.1')
      expect(expected.map((each) => each.className)).toEqual([
        'TypeReference',
        'TypeReference',
        'TypeReference',
      ])
      expect(summaryOf(version)).toEqual(expected)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('starts the comment of JSDoc implements and extends tags after the class', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tsb-jsdoc-class-comment-'))
    const tags = [
      '@augments Base<string> comment',
      '@augments Base   comment',
      '@extends Base\n * comment',
      '@implements {Shape} comment',
      '@implements {Shape}comment',
      '@implements {Shape<{ a: 1 }>}   comment',
      '@extends {ns.Base}\n * comment',
      '@extends {Base comment',
      '@extends Base} comment',
      '@extends {} comment',
      '@extends {Base} see {@link Other} there',
      '@extends {Base}',
    ]
    try {
      writeFileSync(
        join(dir, 'jsdoc.js'),
        tags.map((tag, index) => `/**\n * ${tag}\n */\nclass Impl${index} {}\n`).join(''),
      )
      const commentsOf = (version: string) => {
        using api = new API({ cwd: dir, typescript: `typescript-${version}` })
        using program = api.createProgram(['jsdoc.js'], { noLib: true, allowJs: true })
        const sourceFile = program.getSourceFile('jsdoc.js') as SourceFile
        return sourceFile.statements.map((statement, index) => {
          const comment = statement.jsDoc?.[0]?.tags?.[0]?.comment
          return {
            tag: tags[index],
            range: comment && [comment.pos, comment.end],
            parts: comment?.map(({ kind, pos, end, text }) => [SyntaxKind[kind], pos, end, text]),
          }
        })
      }
      const expected = commentsOf('7.1')
      expect(expected.filter(({ parts }) => parts !== undefined)).toHaveLength(tags.length - 1)
      expect(commentsOf(version)).toEqual(expected)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

// JavaScript with JSDoc types (part of #92). The full tree cannot match
// 7.1 yet, so the known differences are recorded instead of compared.
const jsdocFixture = fileURLToPath(new URL('fixtures/jsdoc/', import.meta.url))

const jsdocShapeOf = (version: string) => {
  const api = new API({ cwd: jsdocFixture, typescript: `typescript-${version}` })
  const { fileNames, options } = api.parseConfigFile('tsconfig.json')
  const program = api.createProgram(fileNames, options)
  const sourceFile = program.getSourceFile('index.js') as SourceFile
  const parameterTags: string[][] = []
  const hasJSDoc: string[] = []
  const collect = (node: Node) => {
    if (node.kind === SyntaxKind.JSDocParameterTag) {
      parameterTags.push(node.getChildren().map((child) => SyntaxKind[child.kind]))
    }
    if ((node.flags & NodeFlags.HasJSDoc) !== 0) {
      hasJSDoc.push(`${SyntaxKind[node.kind]}@${node.pos}`)
    }
    node.getChildren().forEach(collect)
  }
  collect(sourceFile)
  return {
    api,
    statements: sourceFile.statements.map((statement) => SyntaxKind[statement.kind]),
    parameterTags,
    hasJSDoc,
  }
}

describe.each(olderVersions)('JSDoc TypeScript %s', (version) => {
  it('records the known differences from TypeScript 7.1', () => {
    const expected = jsdocShapeOf('7.1')
    const actual = jsdocShapeOf(version)
    try {
      // #52: 7.0 and 7.1 turn @typedef and @callback into
      // JSTypeAliasDeclaration statements; 4.9 to 6.0 lack them.
      const typeAliases = expected.statements.filter((kind) => kind === 'JSTypeAliasDeclaration')
      expect(typeAliases).toHaveLength(2)
      expect(actual.statements).toEqual(
        version === '7.0'
          ? expected.statements
          : expected.statements.filter((kind) => kind !== 'JSTypeAliasDeclaration'),
      )
      // Parameter tag children are visited in source order, as in 7.1.
      expect(actual.parameterTags).toEqual(expected.parameterTags)
      expect(expected.parameterTags.length).toBeGreaterThan(0)
      // #51: 4.9 to 6.0 have no HasJSDoc flag, so it is always missing
      // there; 7.0 matches 7.1.
      expect(actual.hasJSDoc).toEqual(version === '7.0' ? expected.hasJSDoc : [])
      expect(expected.hasJSDoc.length).toBeGreaterThan(0)
    } finally {
      expected.api.close()
      actual.api.close()
    }
  })
})
