import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { API } from '../src/sync'
import type { Node } from '../src/typescript71/dist/ast/ast'
import { SyntaxKind } from '../src/typescript71/enums/syntaxKind.js'
import { TokenFlags } from '../src/typescript71/enums/tokenFlags.js'

const fixture = fileURLToPath(new URL('fixtures/ast/', import.meta.url))

const tokenFlagsOf = (version: string) => {
  using api = new API({ cwd: fixture, typescript: `typescript-${version}` })
  using program = api.createProgram(['bigint.ts'], { noLib: true })
  const sourceFile = program.getSourceFile('bigint.ts')
  if (sourceFile === undefined) throw new Error('bigint.ts is not in the program.')
  const literals: { text: string; flags: number }[] = []
  const visit = (node: Node) => {
    if (node.kind === SyntaxKind.BigIntLiteral) {
      literals.push({
        text: node.getText(),
        flags: (node as Node & { tokenFlags: number }).tokenFlags,
      })
    }
    node.forEachChild(visit)
  }
  visit(sourceFile)
  return literals
}

const reference = tokenFlagsOf('7.1')

describe.each(['4.9', '5.0', '5.9', '6.0', '7.0'])('BigInt flags TypeScript %s', (version) => {
  it('matches TypeScript 7.1 for radix prefixes and numeric separators', () => {
    const separator = TokenFlags.ContainsSeparator
    expect(reference).toEqual([
      { text: '0n', flags: TokenFlags.None },
      { text: '42n', flags: TokenFlags.None },
      { text: '1_000n', flags: separator },
      { text: '0xFFn', flags: TokenFlags.HexSpecifier },
      { text: '0XFFn', flags: TokenFlags.HexSpecifier },
      { text: '0b1n', flags: TokenFlags.BinarySpecifier },
      { text: '0B1n', flags: TokenFlags.BinarySpecifier },
      { text: '0o7n', flags: TokenFlags.OctalSpecifier },
      { text: '0O7n', flags: TokenFlags.OctalSpecifier },
      { text: '0xF_Fn', flags: TokenFlags.HexSpecifier | separator },
      { text: '0XF_Fn', flags: TokenFlags.HexSpecifier | separator },
      { text: '0b1_0n', flags: TokenFlags.BinarySpecifier | separator },
      { text: '0B1_0n', flags: TokenFlags.BinarySpecifier | separator },
      { text: '0o7_1n', flags: TokenFlags.OctalSpecifier | separator },
      { text: '0O7_1n', flags: TokenFlags.OctalSpecifier | separator },
    ])
    expect(tokenFlagsOf(version)).toEqual(reference)
  })
})
