// Copies the files typescript-bridge takes from the typescript-7.1 alias: the JSON schemas
// it redistributes, and the modules it serves on every backend with everything they import:
// TypeScript 7.1's AST module (`typescript/ast`), its enums and its diagnostic formatting.
// Run it after bumping that alias; test/typescriptFiles.test.ts fails while the copies are stale.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'node_modules/typescript-7.1')
const copiedTree = 'src/typescript71'

const moduleRoots = [
  'dist/ast/index.js',
  'dist/ast/index.d.ts',
  'dist/api/node/protocol.generated.js',
  'dist/api/node/protocol.generated.d.ts',
  'dist/api/diagnosticFormatter.js',
  'dist/api/diagnosticFormatter.d.ts',
  'dist/api/diagnosticUtils.js',
  'dist/api/diagnosticUtils.d.ts',
  // The checker's flag and kind enums, which the bridge exports with 7.1's values.
  'enums/caseSensitivity.js',
  'enums/caseSensitivity.d.ts',
  'enums/checkFlags.js',
  'enums/checkFlags.d.ts',
  'enums/elementFlags.js',
  'enums/elementFlags.d.ts',
  'enums/indexKind.js',
  'enums/indexKind.d.ts',
  'enums/modifierFlags.js',
  'enums/modifierFlags.d.ts',
  'enums/nodeBuilderFlags.js',
  'enums/nodeBuilderFlags.d.ts',
  'enums/objectFlags.js',
  'enums/objectFlags.d.ts',
  'enums/scriptKind.js',
  'enums/scriptKind.d.ts',
  'enums/signatureFlags.js',
  'enums/signatureFlags.d.ts',
  'enums/signatureKind.js',
  'enums/signatureKind.d.ts',
  'enums/symbolFlags.js',
  'enums/symbolFlags.d.ts',
  'enums/symbolFormatFlags.js',
  'enums/symbolFormatFlags.d.ts',
  'enums/typeFlags.js',
  'enums/typeFlags.d.ts',
  'enums/typeFormatFlags.js',
  'enums/typeFormatFlags.d.ts',
  'enums/typePredicateKind.js',
  'enums/typePredicateKind.d.ts',
]

const withoutSourceMapComment = (text) => text.replace(/\n\/\/# sourceMappingURL=.*\n?$/, '\n')

// These types would pull the whole client API into the copy. The bridge has a `Diagnostic`
// of its own, and the node handles that the AST type guards also accept become local types.
const rewrites = {
  'dist/api/diagnosticFormatter.d.ts': (text) =>
    text.replace(
      'import type { DiagnosticResponse as Diagnostic } from "./proto.generated.ts";\n',
      'import type { Diagnostic } from "../../../diagnostic";\n',
    ),
  'dist/api/diagnosticUtils.d.ts': (text) =>
    text.replace(
      'import type { Diagnostic } from "./proto.ts";\n',
      'import type { Diagnostic } from "../../../diagnostic";\n',
    ),
  'dist/ast/is.generated.d.ts': (text) =>
    text
      .replace(
        'import type { NodeHandle as AsyncNodeHandle } from "../api/async/api.ts";\n',
        'type AsyncNodeHandle<T extends Node = Node> = NodeHandleLike<T> & { readonly async: true };\n',
      )
      .replace(
        'import type { NodeHandle as SyncNodeHandle } from "../api/sync/api.ts";\n',
        'type SyncNodeHandle<T extends Node = Node> = NodeHandleLike<T> & { readonly async: false };\n',
      ),
}

const rewrite = (file) => (text) => withoutSourceMapComment((rewrites[file] ?? ((t) => t))(text))

const relativeImports = (text) =>
  [...text.matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g)].map(([, specifier]) => specifier)

// Follows relative imports from the roots. Declaration files import `.ts` paths that
// resolve to the `.d.ts` next to the `.js`.
const moduleFiles = () => {
  const found = new Set()
  const pending = [...moduleRoots]
  while (pending.length > 0) {
    const file = pending.pop()
    if (found.has(file)) continue
    found.add(file)
    const text = rewrite(file)(readFileSync(join(source, file), 'utf8'))
    for (const specifier of relativeImports(text)) {
      const target = posix.join(posix.dirname(file), specifier)
      const isOwnedByBridge = target.startsWith('../')
      if (isOwnedByBridge) continue
      pending.push(file.endsWith('.d.ts') ? target.replace(/\.(ts|js)$/, '.d.ts') : target)
    }
  }
  return [...found].sort()
}

/** `[path in typescript-7.1, path in this repository, rewrite]` for every copied file. */
export const typescriptFiles = [
  ['schemas/tsconfig.schema.json', 'schemas/tsconfig.schema.json'],
  ['schemas/jsconfig.schema.json', 'schemas/jsconfig.schema.json'],
  ['schemas/contentmapper.schema.json', 'schemas/contentmapper.schema.json'],
  ...(existsSync(source) ? moduleFiles() : []).map((file) => [file, `${copiedTree}/${file}`]),
].map(([from, to]) => [from, to, rewrite(from)])

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  rmSync(join(root, copiedTree), { recursive: true, force: true })
  for (const [from, to, apply] of typescriptFiles) {
    mkdirSync(dirname(join(root, to)), { recursive: true })
    writeFileSync(join(root, to), apply(readFileSync(join(source, from), 'utf8')))
  }
  console.log(`Copied ${typescriptFiles.length} files from typescript-7.1.`)
}
