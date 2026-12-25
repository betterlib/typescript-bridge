import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  type Declaration,
  isEntityName,
  isExportAssignment,
  isIdentifier,
  isImportClause,
  isObjectLiteralExpression,
  isPartOfTypeNode,
  type Node,
  SyntaxKind,
} from '../src/ast'
import { API as AsyncAPI } from '../src/async'
import {
  API,
  type Symbol as CheckerSymbol,
  JsxEmit,
  ModuleKind,
  ScriptTarget,
  TypeFormatFlags,
  UnavailableError,
} from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/checkerPositions/', import.meta.url))
const files = [
  'queries.ts',
  'script.ts',
  'library.ts',
  'defaults.ts',
  'typeNames.ts',
  'spread.ts',
  'exported.ts',
]
/** Where only the positions are compared: the nodes of JSDoc differ between versions. */
const commentFiles = ['comments.ts', 'commentsInJs.js']
const elementsFile = 'elements.tsx'

const nodesOf = (root: Node) => {
  const nodes: Node[] = []
  const collect = (node: Node) => {
    nodes.push(node)
    node.forEachChild(collect)
  }
  collect(root)
  return nodes
}

const describeNode = (node: Node | undefined) =>
  node && `${SyntaxKind[node.kind]} ${node.getStart()} ${node.getText().slice(0, 30)}`

/** Module names are absolute paths, whose spelling differs, and unique symbols end in an id. */
const nameOf = (symbol: CheckerSymbol | undefined) =>
  symbol?.name.replace(/^".*\/(?=[^/]*"$)/, '"').replace(/@\d+$/, '')

const answersOf = (version: string) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram([...files, ...commentFiles, elementsFile], {
    allowJs: true,
    checkJs: true,
    jsx: JsxEmit.Preserve,
    module: ModuleKind.ESNext,
    noEmit: true,
    strict: true,
    target: ScriptTarget.ESNext,
    types: [],
  })
  const { checker } = program.getProject()
  const sourceFiles = files.map((file) => {
    const sourceFile = program.getSourceFile(file)
    if (sourceFile === undefined) throw new Error(`The fixture has no ${file}.`)
    return sourceFile
  })
  const nodes = sourceFiles.flatMap(nodesOf)
  const positioned = ['queries.ts', ...commentFiles, elementsFile].map((file) => {
    const length = program.getSourceFile(file)?.text.length ?? 0
    const positions = Array.from({ length: length + 1 }, (_, position) => position)
    return {
      file,
      symbols: checker.getSymbolAtPosition(file, positions),
      types: checker.getTypeAtPosition(file, positions),
    }
  })
  const referencesIn = (file: string) => {
    const symbols = positioned.find((answers) => answers.file === file)?.symbols ?? []
    const referenced = new Set(symbols.filter((symbol) => symbol !== undefined))
    return [...referenced].map((symbol) => [
      nameOf(symbol),
      ...checker
        .getReferencesToSymbolInFile(file, symbol)
        .map((handle) => describeNode(handle.resolve())),
    ])
  }

  return {
    symbolsOfNodes: Object.fromEntries(
      nodes.map((node) => [describeNode(node), nameOf(checker.getSymbolOfNode(node))]),
    ),
    typesOfNodes: nodes
      .filter(
        (node) =>
          isImportClause(node) ||
          isExportAssignment(node) ||
          (isEntityName(node) && isPartOfTypeNode(node)),
      )
      .map(
        (node) => `${describeNode(node)}: ${checker.typeToString(checker.getTypeAtLocation(node))}`,
      ),
    symbolsOfDeclarations: nodes
      .filter(({ kind }) => kind === SyntaxKind.InterfaceDeclaration)
      .map((node) => {
        const symbol = checker.getSymbolOfDeclaration(node as Declaration)
        return [nameOf(symbol), symbol.declarations.length]
      }),
    symbolsOfFiles: checker.getSymbolOfSourceFile(files).map(nameOf),
    symbolsAtPositions: positioned.flatMap(({ file, symbols }) =>
      symbols.map((symbol, position) => `${file} ${position} ${nameOf(symbol)}`),
    ),
    typesAtPositions: positioned.flatMap(({ file, types }) =>
      types.map(
        (type, position) =>
          `${file} ${position} ${type && checker.typeToString(type, undefined, TypeFormatFlags.NoTruncation)}`,
      ),
    ),
    references: referencesIn('queries.ts'),
    referencesOfElements: referencesIn(elementsFile),
  }
}

const reference = answersOf('7.1')

describe.each(['4.9', '5.0', '5.9', '6.0', '7.0'])('TypeScript %s', (version) => {
  const answers = answersOf(version)
  const questions = Object.keys(reference) as (keyof typeof reference)[]

  it.each(questions)('answers %s as TypeScript 7.1 does', (question) => {
    expect(answers[question]).toEqual(reference[question])
  })
})

describe.each(['4.9', '5.9', '7.0', '7.1'])('Files and positions on TypeScript %s', (version) => {
  it('takes one position or a list, and gives the same objects as for the node', () => {
    using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
    using program = api.createProgram(['library.ts'], { types: [] })
    const { checker } = program.getProject()
    const sourceFile = program.getSourceFile('library.ts') as Node
    const name = nodesOf(sourceFile).find(isIdentifier) as Node
    const symbol = checker.getSymbolAtLocation(name)

    expect(symbol?.name).toBe('shared')
    expect(checker.getSymbolAtPosition('library.ts', name.getStart())).toBe(symbol)
    expect(checker.getSymbolAtPosition('library.ts', [name.getStart()])).toEqual([symbol])
    expect(checker.getSymbolOfNode(name.parent)).toBe(symbol)
    expect(checker.getTypeAtPosition('library.ts', name.getStart())).toBe(
      checker.getTypeAtLocation(name),
    )
    expect(checker.getSymbolOfSourceFile('library.ts')).toBe(
      checker.getSymbolAtLocation(sourceFile),
    )
  })

  it('throws for a file that is not in the program', () => {
    using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
    using program = api.createProgram(['library.ts'], { types: [] })
    const { checker } = program.getProject()
    expect(() => checker.getSymbolAtPosition('missing.ts', 0)).toThrow('source file not found')
    expect(() => checker.getSymbolOfSourceFile('missing.ts')).toThrow('source file not found')
  })
})

it('says when TypeScript 7.0 does not reveal what a node declares', () => {
  using api = new API({ cwd: fixture, typescript: 'typescript-7.0' })
  using program = api.createProgram(['onlySpread.ts'], { types: [] })
  const { checker } = program.getProject()
  const literal = nodesOf(program.getSourceFile('onlySpread.ts') as Node).find(
    isObjectLiteralExpression,
  )
  expect(() => checker.getSymbolOfNode(literal as Node)).toThrow(UnavailableError)
})

it('takes one position or a list with the async API', async () => {
  await using api = new AsyncAPI({ cwd: fixture, typescript: 'typescript-5.9' })
  const program = await api.createProgram(['library.ts'], { types: [] })
  const { checker } = await program.getProject()
  const at = 'export const '.length
  const symbol = await checker.getSymbolAtPosition('library.ts', at)
  const [first] = await checker.getSymbolAtPosition('library.ts', [at])
  expect(symbol?.name).toBe('shared')
  expect(first).toBe(symbol)
})
