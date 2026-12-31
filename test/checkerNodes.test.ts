import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  isArrayTypeNode,
  isFunctionLike,
  isIdentifier,
  isImportTypeNode,
  isLiteralTypeNode,
  isParenthesizedTypeNode,
  isPropertyAccessExpression,
  isStringLiteral,
  isUnionTypeNode,
  type Node,
  type NodeArray,
  SyntaxKind,
  TokenFlags,
} from '../src/ast'
import {
  API,
  type CheckerMethod,
  type Symbol as CheckerSymbol,
  NodeBuilderFlags,
  SymbolFlags,
  UnavailableError,
} from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/checkerNodes/', import.meta.url))

const { IgnoreErrors, NoTruncation, UseFullyQualifiedType } = NodeBuilderFlags
const flagsToTry = [undefined, IgnoreErrors | NoTruncation, IgnoreErrors | UseFullyQualifiedType]
const signatureKinds = [
  SyntaxKind.CallSignature,
  SyntaxKind.ConstructSignature,
  SyntaxKind.FunctionType,
  SyntaxKind.MethodSignature,
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.ArrowFunction,
  SyntaxKind.GetAccessor,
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

/** Everything that tells two trees apart, such as `TypeReference(Identifier "Box")`, except for parentheses. */
const shapeOf = (node: Node | undefined, parent?: Node): string => {
  if (node === undefined) return 'none'
  if (isParenthesizedTypeNode(node)) return shapeOf(node.type, node)
  const { text, operator, tokenFlags } = node as Node & Record<string, unknown>
  const data = [text, operator, tokenFlags, isImportTypeNode(node) && node.isTypeOf]
    .filter((value) => value !== undefined && value !== 0 && value !== false)
    .map((value) => ` ${JSON.stringify(value)}`)
  const children: string[] = []
  node.forEachChild(
    (child) => void children.push(shapeOf(child, node)),
    (list: NodeArray<Node>) =>
      void children.push(`[${list.map((child) => shapeOf(child, node)).join(', ')}]`),
  )
  const orphan = node.parent === parent ? '' : ' (wrong parent)'
  return `${SyntaxKind[node.kind]}${data.join('')}${orphan}(${children.join(', ')})`
}

const answersOf = (version: string, file = 'nodes.ts') => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram([file], { strict: true, types: [] })
  const { checker } = program.getProject()
  const sourceFile = program.getSourceFile(file) as Node
  const nodes = nodesOf(sourceFile)
  const names = nodes.filter(
    (node) => isIdentifier(node) && (node.parent as { name?: Node }).name === node,
  )
  const symbols = names.flatMap((name) => {
    const symbol = checker.getSymbolAtLocation(name)
    return symbol === undefined ? [] : [[name, symbol] as const]
  })
  const answers: Record<string, string> = {}
  const ask = (
    method: CheckerMethod,
    subject: string,
    question: (enclosing: Node | undefined, flags: NodeBuilderFlags | undefined) => string,
    enclosings: readonly (Node | undefined)[],
  ) => {
    for (const enclosing of enclosings)
      for (const flags of flagsToTry) {
        const key = `${method} ${subject} ${flags} ${enclosing && SyntaxKind[enclosing.kind]}`
        try {
          answers[key] = question(enclosing, flags)
        } catch (error) {
          answers[key] = error instanceof UnavailableError ? 'unavailable' : `threw ${error}`
        }
      }
  }
  const forSymbol = (name: Node, symbol: CheckerSymbol) => {
    const subject = `${symbol.name}:${name.pos}`
    const places = [undefined, sourceFile, name.parent]
    const type = checker.getTypeOfSymbolAtLocation(symbol, name)
    ask('typeToTypeNode', subject, (at, f) => shapeOf(checker.typeToTypeNode(type, at, f)), places)
    for (const meaning of [SymbolFlags.Value, SymbolFlags.Type]) {
      ask(
        'symbolToEntityName',
        `${subject} ${meaning}`,
        (at, f) => shapeOf(checker.symbolToEntityName(symbol, meaning, at, f)),
        places,
      )
      ask(
        'symbolToExpression',
        `${subject} ${meaning}`,
        (at, f) => shapeOf(checker.symbolToExpression(symbol, meaning, at, f)),
        places,
      )
    }
    ask(
      'symbolToTypeParameterDeclarations',
      subject,
      (at, f) =>
        checker
          .symbolToTypeParameterDeclarations(symbol, at, f)
          ?.map((node) => shapeOf(node))
          .join() ?? 'none',
      places,
    )
    for (const parameter of type.getCallSignatures()[0]?.getParameters() ?? [])
      ask(
        'symbolToParameterDeclaration',
        `${parameter.name} of ${subject}`,
        (at, f) => shapeOf(checker.symbolToParameterDeclaration(parameter, at, f)),
        places,
      )
    if ((symbol.flags & SymbolFlags.TypeParameter) !== 0) {
      const parameter = checker.getDeclaredTypeOfSymbol(symbol)
      if (parameter.isTypeParameter())
        ask(
          'typeParameterToDeclaration',
          subject,
          (at, f) => shapeOf(checker.typeParameterToDeclaration(parameter, at, f)),
          places,
        )
    }
    if ((symbol.flags & (SymbolFlags.Interface | SymbolFlags.Class)) !== 0)
      for (const info of checker.getIndexInfosOfType(checker.getDeclaredTypeOfSymbol(symbol)))
        ask(
          'indexInfoToIndexSignatureDeclaration',
          subject,
          (at, f) => shapeOf(checker.indexInfoToIndexSignatureDeclaration(info, at, f)),
          places,
        )
  }
  for (const [name, symbol] of symbols) forSymbol(name, symbol)
  for (const node of nodes.filter(isFunctionLike)) {
    const signature = checker.getSignatureFromDeclaration(node)
    for (const kind of signatureKinds)
      ask(
        'signatureToSignatureDeclaration',
        `${SyntaxKind[kind]} ${node.pos}`,
        (at, f) => shapeOf(checker.signatureToSignatureDeclaration(signature, kind, at, f)),
        [undefined, node],
      )
    for (const parameter of signature.getParameters())
      ask(
        'symbolToParameterDeclaration',
        `${parameter.name}:${node.pos}`,
        (at, f) => shapeOf(checker.symbolToParameterDeclaration(parameter, at, f)),
        [undefined, node],
      )
  }
  return answers
}

const classic = ['4.9', '5.0', '5.9', '6.0']

/** Where an older version writes the same thing in another way. */
const isKnownDifference = (version: string, question: string) => {
  // Classic versions name the variable of a local interface, where 7.1 names the interface.
  const namesVariable = / argument:.* PropertySignature$/.test(question)
  // Before 5.1, the type of an optional parameter keeps its `undefined`.
  const keepsUndefined =
    /^(typeToTypeNode (values|method)|symbolToParameterDeclaration (value of method|__1 of handled)):/.test(
      question,
    ) && !question.endsWith(' undefined')
  return (
    (classic.includes(version) && namesVariable) ||
    (['4.9', '5.0'].includes(version) && keepsUndefined)
  )
}

const reference = answersOf('7.1')
const constantReference = answersOf('7.1', 'constant.ts')

describe.each([...classic, '7.0'])('nodes built by TypeScript %s', (version) => {
  it('are the ones TypeScript 7.1 builds', () => {
    const answers = answersOf(version)
    const comparable = (of: typeof answers) =>
      Object.entries(of).filter(([question]) => !isKnownDifference(version, question))
    expect(comparable(answers)).toEqual(comparable(reference))
  })
})

it.each(['5.0', '5.9', '6.0', '7.0'])('%s keeps the modifiers of a type parameter', (version) => {
  expect(answersOf(version, 'constant.ts')).toEqual(constantReference)
})

/** Names of modules, enum members with quotes and members of `declare global`, on a fixture with all of them. */
const symbolNamesOf = (version: string) => {
  const cwd = fileURLToPath(new URL('fixtures/checkerEmulated/', import.meta.url))
  using api = new API({ cwd, typescript: `typescript-${version}` })
  using program = api.createProgram(['symbols.ts'], { strict: true, types: [] })
  const { checker } = program.getProject()
  const sourceFile = program.getSourceFile('symbols.ts') as Node
  const { Value, Type } = SymbolFlags
  const symbols = nodesOf(sourceFile).flatMap((node) =>
    node === sourceFile ? checker.getSymbolOfNode(node) : checker.getSymbolAtLocation(node),
  )
  return [...new Set(symbols)].flatMap((symbol) =>
    [undefined, sourceFile].flatMap((at) =>
      flagsToTry.flatMap((flags) =>
        [Value, Type].flatMap((meaning) =>
          (['symbolToExpression', 'symbolToEntityName'] as const).map((method) => {
            if (symbol === undefined) return 'none'
            // The name of a unique symbol ends with an id of its own in each program.
            const label = symbol.name.replace(/@\d+$/, '')
            const question = `${method} ${label} ${at && 'file'} ${flags} ${meaning}`
            try {
              return `${question}: ${shapeOf(checker[method](symbol, meaning, at, flags))}`
            } catch (error) {
              if (error instanceof UnavailableError) return `${question}: unavailable`
              throw error
            }
          }),
        ),
      ),
    ),
  )
}

it('7.0 names the symbols of a module as TypeScript 7.1 does', () => {
  const names = symbolNamesOf('7.0')
  const isAnswered = (name: string) => !name.endsWith(': unavailable')
  expect(names.filter(isAnswered)).toEqual(
    symbolNamesOf('7.1').filter((_name, index) => isAnswered(names[index] as string)),
  )
  const unanswered = names.filter((name) => !isAnswered(name)).map((name) => name.split(' ')[1])
  // Members of global interfaces whose variable cannot be told.
  expect([...new Set(unanswered)]).toEqual(['added', 'length'])
})

describe.each([...classic, '7.0', '7.1'])('a node built by TypeScript %s', (version) => {
  const setUp = () => {
    const api = new API({ cwd: fixture, typescript: `typescript-${version}` })
    const program = api.createProgram(['nodes.ts'], { strict: true, target: 99, types: [] })
    const { checker } = program.getProject()
    const sourceFile = program.getSourceFile('nodes.ts') as Node
    const nodes = nodesOf(sourceFile)
    const typeOf = (name: string) =>
      checker.getTypeAtLocation(
        nodes.find((node) => isIdentifier(node) && node.text === name) as Node,
      )
    return { api, checker, sourceFile, nodes, typeOf }
  }

  it('belongs to no file', () => {
    const { api, checker, typeOf } = setUp()
    using _api = api
    const built = checker.typeToTypeNode(typeOf('shown')) as Node
    expect(nodesOf(built).map(({ pos, end }) => [pos, end])).toEqual(
      nodesOf(built).map(() => [-1, -1]),
    )
    expect(built.parent).toBeUndefined()
    expect(() => checker.getTypeAtLocation(built)).toThrow()
  })

  it('follows the flags', () => {
    const { api, checker, typeOf } = setUp()
    using _api = api
    const write = (name: string, flag: NodeBuilderFlags) =>
      shapeOf(checker.typeToTypeNode(typeOf(name), undefined, IgnoreErrors | flag))
    expect(write('functions', NodeBuilderFlags.WriteArrayAsGenericType)).toMatch(
      /^TypeReference\(Identifier "Array"\(\), \[FunctionType/,
    )
    const { UseSingleQuotesForStringLiteralType } = NodeBuilderFlags
    expect(write('shown', UseSingleQuotesForStringLiteralType)).toContain(
      `StringLiteral "q" ${TokenFlags.SingleQuote}`,
    )
    expect(write('shown', NodeBuilderFlags.None)).toContain('StringLiteral "q"()')
  })

  it('follows the single quote flag on import types, including nested ones', () => {
    const { api, checker, typeOf } = setUp()
    using _api = api
    const [signature] = typeOf('readSpace').getCallSignatures()
    if (signature === undefined) throw new Error('Fixture signature missing')
    const literals = (node: Node | undefined) =>
      node === undefined
        ? []
        : nodesOf(node)
            .filter(isImportTypeNode)
            .flatMap(({ argument }) =>
              isLiteralTypeNode(argument) && isStringLiteral(argument.literal)
                ? [argument.literal.tokenFlags & TokenFlags.SingleQuote]
                : [],
            )
    const { UseSingleQuotesForStringLiteralType } = NodeBuilderFlags
    const buildType = (flags: NodeBuilderFlags) =>
      checker.typeToTypeNode(typeOf('spaceType'), undefined, IgnoreErrors | flags)
    const buildSignature = (flags: NodeBuilderFlags) =>
      checker.signatureToSignatureDeclaration(
        signature,
        SyntaxKind.FunctionType,
        undefined,
        IgnoreErrors | flags,
      )
    expect(literals(buildType(UseSingleQuotesForStringLiteralType))).toEqual([
      TokenFlags.SingleQuote,
    ])
    expect(literals(buildType(NodeBuilderFlags.None))).toEqual([0])
    const built = buildSignature(UseSingleQuotesForStringLiteralType)
    expect(literals(built)).toEqual([TokenFlags.SingleQuote, TokenFlags.SingleQuote])
    expect(shapeOf(built)).not.toContain('(wrong parent)')
    expect(literals(buildSignature(NodeBuilderFlags.None))).toEqual([0, 0])
  })

  it('has no parentheses that only a printer needs', () => {
    const { api, checker, typeOf } = setUp()
    using _api = api
    const [many] = typeOf('many').getCallSignatures()
    const rest = many?.getParameters().at(-1) as CheckerSymbol
    const type = checker.symbolToParameterDeclaration(rest)?.type as Node
    expect(isArrayTypeNode(type) && isUnionTypeNode(type.elementType)).toBe(true)
  })

  it('names the global variable of an interface', () => {
    const { api, checker, sourceFile, nodes, typeOf } = setUp()
    using _api = api
    const access = nodes
      .filter(isPropertyAccessExpression)
      .find((node) => node.getText() === 'Symbol.iterator')
    const iterator = checker.getSymbolAtLocation(access?.name as Node) as CheckerSymbol
    const { Value } = SymbolFlags
    expect(shapeOf(checker.symbolToExpression(iterator, Value, sourceFile))).toBe(
      'PropertyAccessExpression(Identifier "Symbol"(), Identifier "iterator"())',
    )
    expect(checker.symbolToString(iterator, sourceFile, Value)).toBe('Symbol.iterator')

    const member = typeOf('descriptor').getProperty('writable') as CheckerSymbol
    const write = () => shapeOf(checker.symbolToEntityName(member, Value, sourceFile))
    if (version === '7.0') expect(write).toThrow(UnavailableError)
    // Classic versions take any variable in scope for it.
    else expect(write()).toContain(version === '7.1' ? '"PropertyDescriptor"' : '"descriptor"')
  })
})
