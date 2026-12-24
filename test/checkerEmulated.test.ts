import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  isFunctionLike,
  isImportTypeNode,
  isParameterDeclaration,
  isPropertyAccessExpression,
  isQualifiedName,
  isTupleTypeNode,
  type Node,
  SyntaxKind,
} from '../src/ast'
import { API, type Checker, SymbolFlags, TypeFormatFlags, UnavailableError } from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/checkerEmulated/', import.meta.url))
const files = ['signatures.ts', 'parameters.ts', 'untyped.js']
const formats = [
  undefined,
  TypeFormatFlags.None,
  TypeFormatFlags.NoTruncation,
  TypeFormatFlags.WriteArrowStyleSignature,
  TypeFormatFlags.WriteArrayAsGenericType,
  TypeFormatFlags.UseSingleQuotesForStringLiteralType,
  TypeFormatFlags.OmitParameterModifiers,
  TypeFormatFlags.UseFullyQualifiedType,
]

const nodesOf = (root: Node) => {
  const nodes: Node[] = []
  const collect = (node: Node) => {
    nodes.push(node)
    node.forEachChild(collect)
  }
  collect(root)
  return nodes
}

const describeNode = (node: Node) =>
  `${SyntaxKind[node.kind]} ${node.getStart()} ${node.getText().slice(0, 30)}`

const answersOf = (version: string) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(files, {
    allowJs: true,
    checkJs: true,
    strict: true,
    types: [],
  })
  const { checker } = program.getProject()
  const nodes = files.flatMap((file) => nodesOf(program.getSourceFile(file) as Node))
  return {
    optionalParameters: nodes
      .filter(isParameterDeclaration)
      .map((node) => `${describeNode(node)}: ${checker.isOptionalParameter(node)}`),
    implementations: nodes
      .filter(isFunctionLike)
      .map((node) => `${describeNode(node)}: ${checker.isImplementationOfOverload(node)}`),
    signatures: nodes.filter(isFunctionLike).flatMap((node) => {
      const signature = checker.getSignatureFromDeclaration(node)
      return formats.flatMap((format) =>
        [undefined, node].map((enclosing) =>
          checker.signatureToString(signature, enclosing, format),
        ),
      )
    }),
  }
}

const reference = answersOf('7.1')

describe.each(['7.0'])('TypeScript %s', (version) => {
  const answers = answersOf(version)
  it.each(Object.keys(reference) as (keyof typeof reference)[])(
    'answers %s as TypeScript 7.1 does',
    (question) => {
      expect(answers[question]).toEqual(reference[question])
    },
  )
})

/** One entry for each element of `Written` in types.ts, in the same order. */
const typeQuestions = [
  ['getUnknownType'],
  ['getBigIntType'],
  ['getNonPrimitiveType'],
  ['getTrueType'],
  ['getFalseType'],
  ['getStringLiteralType', 'text'],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a placeholder that must stay text
  ['getStringLiteralType', '\'quoted\' "text" `${here}` \\ \n \u{1F600}'],
  ['getStringLiteralType', ''],
  ['getNumberLiteralType', 0],
  ['getNumberLiteralType', 42],
  ['getNumberLiteralType', -1.5],
  ['getNumberLiteralType', 1e21],
  ['getBigIntLiteralType', 0n],
  ['getBigIntLiteralType', 12n],
  ['getBigIntLiteralType', -12n],
  ['getBigIntLiteralType', 2n ** 70n],
] as const

const typeAnswersOf = (version: string) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(['types.ts'], { strict: true, target: 99, types: [] })
  const { checker } = program.getProject()
  const written = nodesOf(program.getSourceFile('types.ts') as Node).find(isTupleTypeNode)
  if (written?.elements.length !== typeQuestions.length) {
    throw new Error('`Written` does not match the questions.')
  }
  return typeQuestions.map(([method, value], index) => {
    if (api.bridge.capability(`checker.${method}`) === 'unavailable') return 'unavailable'
    const type = (checker[method] as (value: unknown) => ReturnType<Checker['getTrueType']>)(value)
    return {
      method,
      text: checker.typeToString(type, undefined, TypeFormatFlags.NoTruncation),
      value: type.isLiteralType() ? type.value : undefined,
      isWrittenType: type === checker.getTypeFromTypeNode(written.elements[index] as never),
      isFresh: type.isLiteralType() ? type === type.getFreshType() : undefined,
      isRepeatable: type === (checker[method] as (value: unknown) => unknown)(value),
    }
  })
}

const typeReference = typeAnswersOf('7.1')

const symbolAnswersOf = (version: string) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(['symbols.ts'], { strict: true, target: 99, types: [] })
  const { checker } = program.getProject()
  const root = program.getSourceFile('symbols.ts') as Node
  const nodes = nodesOf(root)
  const shadowing = nodes.find((node) => node.getText() === '[Color, Outer, instance]')
  const symbols = new Map(
    nodes.flatMap((node) => {
      const symbol = checker.getSymbolAtLocation(node)
      return symbol === undefined ? [] : [[symbol, node] as const]
    }),
  )
  const ask = (answer: () => unknown) => {
    try {
      return answer()
    } catch (error) {
      if (error instanceof UnavailableError) return 'unavailable'
      throw error
    }
  }
  return [...symbols].map(([symbol, node]) => ({
    node: describeNode(node),
    name: checker.symbolToString(symbol),
    qualifiedName: checker.getFullyQualifiedName(symbol),
    accessibleNames: [root, node, shadowing].flatMap((enclosing) =>
      [undefined, SymbolFlags.Value, SymbolFlags.Type, SymbolFlags.Namespace].map((meaning) =>
        ask(() => checker.symbolToString(symbol, enclosing, meaning)),
      ),
    ),
    formatted: [0, 1, 2, 4, 8, 16, 32].flatMap((flags) =>
      [undefined, root].map((enclosing) =>
        ask(() => checker.symbolToString(symbol, enclosing, undefined, flags)),
      ),
    ),
    roots: ask(() =>
      checker
        .getRootSymbols(symbol)
        .map((found) => (found === symbol ? 'itself' : checker.getFullyQualifiedName(found))),
    ),
  }))
}

describe('symbols of TypeScript 7.0', () => {
  const expected = symbolAnswersOf('7.1')
  const answers = symbolAnswersOf('7.0')

  it.each(['node', 'name', 'qualifiedName', 'formatted'] as const)(
    'have the same %s as on TypeScript 7.1',
    (question) => {
      const all = (of: typeof answers) => of.map((answer) => [answer.node, answer[question]])
      expect(all(answers)).toEqual(all(expected))
    },
  )

  it('have the same accessible names, except for interface members as values', () => {
    const interfaceMembers = ['added', 'length']
    answers.forEach(({ node, name, accessibleNames }, index) => {
      const known = expected[index]?.accessibleNames.map((answer, position) => {
        const isMemberAsValue = interfaceMembers.includes(name) && position % 4 === 1
        return isMemberAsValue && accessibleNames[position] === 'unavailable'
          ? 'unavailable'
          : answer
      })
      expect([node, accessibleNames]).toEqual([node, known])
    })
    expect(answers.flatMap(({ accessibleNames }) => accessibleNames)).toContain('unavailable')
  })

  it('have the same roots, except where several or no declarations are behind them', () => {
    const unanswered = answers.filter(({ roots }) => roots === 'unavailable')
    expect(unanswered.map(({ node }) => node.replace(/ \d+/, ''))).toEqual([
      'Identifier a',
      'Identifier a',
      'FirstLiteralToken 0',
    ])
    answers.forEach(({ node, roots }, index) => {
      if (roots !== 'unavailable') expect([node, roots]).toEqual([node, expected[index]?.roots])
    })
  })
})

describe.each(['4.9', '5.0', '5.9', '7.0'])('types of TypeScript %s', (version) => {
  const answers = typeAnswersOf(version)
  it.each(typeQuestions.map((question, index) => [question.map(String).join(' '), index] as const))(
    'answers %s as TypeScript 7.1 does',
    (_question, index) => {
      if (version === '7.0' && index > 4) expect(answers[index]).toBe('unavailable')
      else expect(answers[index]).toEqual(typeReference[index])
    },
  )
})

it.each(['4.9', '5.0'])('finds literal types that no code can write on %s', (version) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(['types.ts'], { types: [] })
  const { checker } = program.getProject()
  const literalValue = (type: ReturnType<Checker['getTrueType']>) =>
    type.isLiteralType() ? type.value : undefined
  expect(
    [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].map((value) =>
      literalValue(checker.getNumberLiteralType(value)),
    ),
  ).toEqual([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])
  expect(literalValue(checker.getStringLiteralType('\uD800'))).toBe('\uD800')
})

it('has no `object` type to give on 7.0 without the standard library', () => {
  using api = new API({ cwd: fixture, typescript: 'typescript-7.0' })
  using program = api.createProgram(['types.ts'], { noLib: true, types: [] })
  const { checker } = program.getProject()
  expect(() => checker.getNonPrimitiveType()).toThrow(UnavailableError)
})

/** Checks that the lines agree with those of 7.1, and returns the ones without an answer. */
const unansweredOf = (lines: readonly string[], expected: readonly string[]) => {
  const isAnswered = (line: string) => !line.endsWith(': unavailable')
  expect(lines.filter(isAnswered)).toEqual(
    expected.filter((_line, index) => isAnswered(lines[index] as string)),
  )
  return lines.filter((line) => !isAnswered(line)).map((line) => line.replace(': unavailable', ''))
}

const awaitedTypesOf = (version: string) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(['awaited.ts'], { strict: true, target: 99, types: [] })
  const { checker } = program.getProject()
  const written = nodesOf(program.getSourceFile('awaited.ts') as Node).filter(isTupleTypeNode)
  return written
    .flatMap(({ elements }) => elements)
    .map((element) => {
      const type = checker.getTypeFromTypeNode(element as never)
      const awaited = () => {
        try {
          const found = checker.getAwaitedType(type)
          return found === undefined ? 'an error' : checker.typeToString(found)
        } catch (error) {
          if (error instanceof UnavailableError) return 'unavailable'
          throw error
        }
      }
      return `await ${checker.typeToString(type)}: ${awaited()}`
    })
}

it('finds the awaited types that need no new type on 7.0', () => {
  expect(unansweredOf(awaitedTypesOf('7.0'), awaitedTypesOf('7.1'))).toEqual([
    'await T',
    'await P',
    'await E',
    'await U',
    'await Promise<T>',
    'await string | T',
    'await T',
    'await number | Promise<string>',
    'await Promise<1> | undefined',
    'await Overloaded',
  ])
})

const propertyNames = [
  ...['open', 'guarded', 'closed', '#hidden', 'planned', 'plan', 'act', 'computed', 'parameter'],
  ...[
    'shared',
    'guardedShared',
    'closedShared',
    'own',
    'extra',
    'length',
    'missing',
    'Inside',
    'inside',
    'Shown',
  ],
]

const accessAnswersOf = (version: string) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(['access.ts'], { strict: true, target: 99, types: [] })
  const { checker } = program.getProject()
  const accesses = nodesOf(program.getSourceFile('access.ts') as Node).filter(
    (node) => isPropertyAccessExpression(node) || isQualifiedName(node) || isImportTypeNode(node),
  )
  return accesses.flatMap((node) =>
    propertyNames.map((name) => {
      const isValid = () => {
        try {
          return checker.isValidPropertyAccess(node, name)
        } catch (error) {
          if (error instanceof UnavailableError) return 'unavailable'
          throw error
        }
      }
      return `${describeNode(node)} ${name}: ${isValid()}`
    }),
  )
}

it('tells which properties may be accessed on 7.0', () => {
  // Only the context gives a `this` type to the method and the function expression these are in.
  expect(unansweredOf(accessAnswersOf('7.0'), accessAnswersOf('7.1'))).toEqual(
    ['2129', '2218'].flatMap((position) =>
      ['guarded', 'plan', 'act', 'parameter'].map(
        (name) => `PropertyAccessExpression ${position} base.open ${name}`,
      ),
    ),
  )
})
