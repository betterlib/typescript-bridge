import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { isTypeAliasDeclaration } from '../src/ast'
import { API, SignatureKind, TypeFormatFlags } from '../src/sync'

const flagSets = {
  default: undefined,
  none: TypeFormatFlags.None,
  multiline: TypeFormatFlags.MultilineObjectLiterals,
  multilineInAlias: TypeFormatFlags.MultilineObjectLiterals | TypeFormatFlags.InTypeAlias,
}

let directory: string
beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'tsb-multiline-types-'))
  writeFileSync(
    join(directory, 'types.ts'),
    [
      'export type Flat = { a: number; b: string }',
      'export type Nested = { a: { b: { c: 1 } }; list: { d: 2 }[]; readonly e?: string }',
      'export type Members = { (x: { a: 1 }): void; new (): { b: 2 }; [key: string]: unknown; m(): 1 }',
      'export type Mapped<T> = { readonly [K in keyof T]?: { value: T[K] } }',
      'export type Callback = (options: { a: 1; b: 2 }) => { c: 3 }',
      'export type Conditional<T> = T extends { a: infer U } ? { u: U } : never',
      'export type Template = `line\nbreak`',
      'export type Tuple = [first: { a: 1 }, second?: { b: 2 }]',
      'export type Empty = {}',
      `export type Long = { ${Array.from({ length: 20 }, (_, index) => `${'member'.repeat(4)}${index}: 1`).join('; ')} }`,
      `export type LongName = { ${'name'.repeat(100)}: 1 }`,
      '',
    ].join('\n'),
  )
})
afterAll(() => rmSync(directory, { recursive: true, force: true }))

const printedOn = (version: string) => {
  using api = new API({ cwd: directory, typescript: `typescript-${version}` })
  using program = api.createProgram(['types.ts'], { types: [] })
  const { checker } = program.getProject()
  const statements = program.getSourceFile('types.ts')?.statements.filter(isTypeAliasDeclaration)
  return (statements ?? []).flatMap((statement) => {
    const type = checker.getTypeAtLocation(statement.type)
    const signatures = checker.getSignaturesOfType(type, SignatureKind.Call)
    return Object.entries(flagSets).map(([name, flags]) => ({
      type: `${statement.name.text} ${name}`,
      text: checker.typeToString(type, undefined, flags),
      signatures: signatures.map((signature) =>
        checker.signatureToString(signature, undefined, flags),
      ),
    }))
  })
}

it.each(['4.9', '5.0', '5.9', '6.0'])(
  'breaks the lines of printed types as TypeScript 7.1 does on TypeScript %s',
  (version) => {
    const expected = printedOn('7.1')
    expect(expected.map(({ text }) => text)).toContain('{\n    a: number;\n    b: string;\n}')
    expect(expected.some(({ text }) => text.endsWith('...'))).toBe(true)
    expect(printedOn(version)).toEqual(expected)
  },
)
