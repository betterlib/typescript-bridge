import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { isCallExpression, isIdentifier, isNewExpression, type Node } from '../src/ast'
import { API as AsyncAPI } from '../src/async'
import { API, type Symbol as CheckerSymbol, type Signature, UnavailableError } from '../src/sync'

const fixture = fileURLToPath(new URL('fixtures/typeMembers/', import.meta.url))

const open = (version: string) => {
  const api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  const program = api.createProgram(['signatures.ts'], { types: [] })
  const { checker } = program.getProject()
  const sourceFile = program.getSourceFile('signatures.ts')
  const module = sourceFile && checker.getSymbolAtLocation(sourceFile)
  if (sourceFile === undefined || module === undefined) throw new Error('No module signatures.ts.')
  return { api, checker, sourceFile, exported: checker.getExportsOfModule(module) }
}

const signaturesOf = (version: string) => {
  const { api, checker, sourceFile, exported } = open(version)
  using _ = api
  const ask = <T>(answer: () => T) => {
    try {
      return answer()
    } catch (error) {
      if (error instanceof UnavailableError) return 'unavailable'
      throw error
    }
  }
  const describeSignature = (signature: Signature) => {
    const target = signature.getTarget()
    return {
      isConstruct: signature.isConstruct,
      isAbstract: signature.isAbstract,
      returns: checker.typeToString(signature.getReturnType()),
      typeArguments: ask(() =>
        signature.getTypeArguments().map((type) => checker.typeToString(type)),
      ),
      targetReturns: target && checker.typeToString(target.getReturnType()),
      parameters: signature
        .getParameters()
        .map((_, index) =>
          ask(() => checker.typeToString(signature.getTypeParameterAtPosition(index))),
        ),
    }
  }

  const answers: Record<string, unknown> = {}
  for (const symbol of exported) {
    const type = checker.getTypeOfSymbol(symbol)
    answers[symbol.name] = {
      call: type.getCallSignatures().map(describeSignature),
      construct: type.getConstructSignatures().map(describeSignature),
    }
    const matches = checker.getDeclaredTypeOfSymbol(symbol).getProperty('matches')
    if (matches !== undefined)
      answers[`${symbol.name}.matches`] = checker
        .getTypeOfSymbol(matches)
        .getCallSignatures()
        .map(describeSignature)
  }
  const visit = (node: Node) => {
    if (isCallExpression(node) || isNewExpression(node))
      answers[node.getText()] = describeSignature(checker.getResolvedSignature(node))
    node.forEachChild(visit)
  }
  visit(sourceFile)
  return answers
}

const parameterDocs = (version: string) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(['signatures.ts', 'parameters.js'], {
    allowJs: true,
    types: [],
  })
  const { checker } = program.getProject()
  const read = (file: string, name: string) => {
    const source = program.getSourceFile(file)
    let symbol: CheckerSymbol | undefined
    const visit = (node: Node) => {
      if (isIdentifier(node) && node.getText() === name)
        symbol ??= checker.getSymbolAtLocation(node)
      node.forEachChild(visit)
    }
    if (source) visit(source)
    if (!symbol) throw new Error(`Missing ${name} in ${file}`)
    return {
      comment: checker.getDocumentationCommentOfSymbol(symbol),
      tags: checker.getJsDocTagsOfSymbol(symbol),
    }
  }
  return {
    typeParameter: read('signatures.ts', 'Input'),
    parameter: read('signatures.ts', 'input'),
    jsParameter: read('parameters.js', 'options'),
    property: read('parameters.js', 'label'),
    inlineTags: read('parameters.js', 'count').tags,
    nestedTags: read('parameters.js', 'opts').tags,
    nameFirstTags: read('parameters.js', 'config').tags,
  }
}

const expectedParameterDocs = parameterDocs('7.1')

const documentationOf = (version: string) => {
  const { api, checker, exported } = open(version)
  using _ = api
  const documentation = (symbol: CheckerSymbol) => ({
    comment: symbol.getDocumentationComment(checker),
    tags: symbol.getJsDocTags(checker),
    sameTags: checker.getJsDocTagsOfSymbol(symbol),
  })
  return Object.fromEntries(
    exported.flatMap((symbol) => {
      const member = checker.getDeclaredTypeOfSymbol(symbol).getProperty('matches')
      return [
        [symbol.name, documentation(symbol)],
        ...(member === undefined ? [] : [[`${symbol.name}.matches`, documentation(member)]]),
      ]
    }),
  )
}

const expectedSignatures = signaturesOf('7.1')
const expectedDocumentation = documentationOf('7.1')

/** The reference with what a version is known to answer differently. */
const expectedSignaturesOn = (version: string) => {
  const adapt = (value: unknown, path: readonly string[]): unknown => {
    if (Array.isArray(value)) return value.map((item) => adapt(item, path))
    if (typeof value !== 'object' || value === null) return value
    return Object.fromEntries(
      Object.entries(value).map(([key, member]) => {
        if (key === 'typeArguments' && ['4.9', '5.0', '7.0'].includes(version))
          return [key, 'unavailable']
        // The first parameter of the `matches` of `super` is `keyof this`.
        if (key === 'parameters' && version === '7.0' && path[0]?.startsWith('super.matches'))
          return [key, ['unavailable', ...member.slice(1)]]
        return [key, adapt(member, [...path, key])]
      }),
    )
  }
  return adapt(expectedSignatures, [])
}

describe.each(['4.9', '5.0', '5.9', '6.0', '7.0'])('Members on TypeScript %s', (version) => {
  it('describes signatures as TypeScript 7.1 does', () => {
    expect(signaturesOf(version)).toEqual(expectedSignaturesOn(version))
  })

  it('reads parameter and property tags as TypeScript 7.1 does', () => {
    expect(parameterDocs(version)).toEqual(expectedParameterDocs)
  })

  it('reads the documentation of symbols as TypeScript 7.1 does', () => {
    const { 'RedocumentsWithTag.matches': tagged, ...others } = documentationOf(version)
    const { 'RedocumentsWithTag.matches': expectedTagged, ...expectedOthers } =
      expectedDocumentation
    expect(others).toEqual(expectedOthers)
    // Before 7.0, `@inheritDoc` copies the comment of the overridden member.
    expect(tagged).toEqual(
      version === '7.0' ? expectedTagged : { ...expectedTagged, comment: 'Compares by key.' },
    )
  })
})

it.each(['5.9', '7.1'])('reads documentation with an async checker (TypeScript %s)', async (v) => {
  await using api = new AsyncAPI({ cwd: fixture, typescript: `typescript-${v}` })
  const program = await api.createProgram(['signatures.ts'], { types: [] })
  const { checker } = await program.getProject()
  const sourceFile = await program.getSourceFile('signatures.ts')
  const module = sourceFile && (await checker.getSymbolAtLocation(sourceFile))
  const map = module && (await checker.getMemberInModuleExports(module, 'map'))
  expect(await map?.getDocumentationComment(checker)).toBe('Maps a value.')
})
