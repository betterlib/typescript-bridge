<h1 align="center">
  <img src="https://raw.githubusercontent.com/betterlib/typescript-bridge/main/assets/icon-logo.svg" alt="typescript-bridge" width="554" height="72">
</h1>

<p align="center">Build on the newest TypeScript. Keep supporting every older one.</p>

[![npm](https://img.shields.io/npm/v/typescript-bridge)](https://www.npmjs.com/package/typescript-bridge)
[![npm downloads](https://img.shields.io/npm/dm/typescript-bridge)](https://www.npmjs.com/package/typescript-bridge)
[![GitHub Workflow Status](https://img.shields.io/github/actions/workflow/status/betterlib/typescript-bridge/ci.yml?branch=main)](https://github.com/betterlib/typescript-bridge/actions)
[![TypeScript](https://img.shields.io/npm/dependency-version/typescript-bridge/peer/typescript?label=typescript)](https://www.npmjs.com/package/typescript-bridge)
[![Types](https://img.shields.io/npm/types/typescript-bridge)](https://www.npmjs.com/package/typescript-bridge)
[![Node](https://img.shields.io/node/v/typescript-bridge)](https://www.npmjs.com/package/typescript-bridge)
[![npm unpacked size](https://img.shields.io/npm/unpacked-size/typescript-bridge)](https://www.npmjs.com/package/typescript-bridge?activeTab=code)
[![GitHub](https://img.shields.io/github/license/betterlib/typescript-bridge)](https://github.com/betterlib/typescript-bridge/blob/main/LICENSE)

typescript-bridge is like Babel, but for the TypeScript compiler API instead of syntax. Write your tool against the TypeScript 7.1 API once, and it runs on the older versions your users have installed. The bridge adapts the API at run time and never transforms source code.

## Install

```sh
npm install typescript-bridge
```

## Usage

This prints the type errors of a project the way `tsc` does:

```ts
import { API, formatDiagnosticsWithColorAndContext } from 'typescript-bridge/sync'

using api = new API({ cwd: process.cwd() })
const { fileNames, options } = api.parseConfigFile('tsconfig.json')
using program = api.createProgram(fileNames, options)

console.log(formatDiagnosticsWithColorAndContext(program.getSemanticDiagnostics(), program))
```

`formatDiagnostics` prints them without colors and source lines. To use the errors as data, read `fileName`, `startPosition`, `code` and `text` of each diagnostic, which have the same shape on every version.

The bridge loads `typescript` from your project and picks a backend for its version:

| TypeScript | Backend | How |
| --- | --- | --- |
| 4.9 to 6.x | classic | Wraps the classic compiler API |
| 7.0 | unstable | Drives `typescript/unstable/sync` through generated in-memory tsconfigs |
| 7.1 to 7.x | native | Uses `typescript/sync` as it is |

Pass `typescript: '<module specifier>'` to drive another installation, such as an npm alias.

### Defaults

Options read from a tsconfig keep the installed TypeScript's own defaults, so results match its `tsc`. Options you pass to `createProgram` directly get the TypeScript 7.1 defaults (`strict`, `target: es2026`, a `module` that follows the target, `moduleResolution: bundler`, and so on). Options you set are never overwritten. This also holds for copies of a tsconfig's options, such as those sent to a worker thread. Use `defaults: 'native'` or `defaults: 'latest'` to choose for every program.

### Reading and changing configs

`readConfigFile` and `parseConfigFileTextToJson` return the JSON of a tsconfig as written, and `parseJsonConfigFileContent` interprets such JSON, so a config can be changed before it is used. `parseCommandLine` does the same with `tsc` arguments. TypeScript 7.0 has no counterpart to it, so there it throws an `UnavailableError`.

```ts
const { config } = api.readConfigFile('tsconfig.json')
const { fileNames, options } = api.parseJsonConfigFileContent(
  { ...config, include: ['src'] },
  { configFileName: 'tsconfig.json' },
)
```

### Finding projects

`api.bridge` has two methods that TypeScript 7.1 does not offer. `findConfigFile` finds the nearest tsconfig for a file or directory, and `parseConfigFileWithReferences` parses a tsconfig with all the projects it references, in the order `tsc --build` builds them.

```ts
const configFile = api.bridge.findConfigFile('packages/app/src/index.ts')!
for (const project of api.bridge.parseConfigFileWithReferences(configFile)) {
  using program = api.createProgram(project.fileNames, { ...project.options, noEmit: true })
  console.log(project.configFileName, program.getSemanticDiagnostics().length)
}
```

Options of a config keep its defaults when you replace some of them in a copy, as above.

### Approximations

When an older TypeScript cannot take an option, the bridge uses the closest value it has and records it. Entries of `lib` are replaced one by one, and left out when nothing comes close. Nothing is approximated silently. Options the installed TypeScript does not know are dropped and recorded with `applied: undefined`. Options that TypeScript 7 removed, such as `baseUrl` or `esModuleInterop: false`, are recorded the same way but still passed on, so TypeScript reports its own error for them.

```ts
using program = api.createProgram(['index.ts'], {})
api.bridge.approximationsOf(program)
// On TypeScript 4.9:
// [{ option: 'target', source: 'default', requested: 'es2026', applied: 'es2022' }, ...]
```

With `approximation: 'error'`, an option you set explicitly that cannot be honored throws an `ApproximationError` instead. `api.bridge.capability(feature)` tells whether a feature is `native`, `emulated` or `unavailable` on the loaded backend. The exported `features` list names every feature `capability` accepts, so tools can print a support table or check their requirements in a loop.

### Syntax trees and the checker

`program.getSourceFile()` returns TypeScript 7.1's AST on every backend, and `typescript-bridge/ast` exports 7.1's node guards, visitors and `SyntaxKind`. `program.getProject().checker` is TypeScript 7.1's checker, with symbols, types and signatures in 7.1's shape and 7.1's flag values. The type guard functions of 7.1, such as `isUnionType`, are exported from `typescript-bridge/sync` and `typescript-bridge/async`.

```ts
import { isIdentifier, type Node } from 'typescript-bridge/ast'

const { checker } = program.getProject()
const visit = (node: Node) => {
  if (isIdentifier(node)) console.log(node.text, checker.typeToString(checker.getTypeAtLocation(node)))
  node.forEachChild(visit)
}
visit(program.getSourceFile('index.ts')!)
```

To read a single file without a program, `api.createSourceFile(fileName, text)` parses text and `api.createSourceFileFromFile(file)` reads it from disk. The `sourceFile` of the result stays readable after `dispose()`:

```ts
using file = api.createSourceFile('button.tsx', 'export const Button = () => <button />')
visit(file.sourceFile)
```

The checker has every query method of 7.1's checker. A method the installed TypeScript cannot answer throws an `UnavailableError`, and `api.bridge.capability('checker.<method>')` reports it as `unavailable` beforehand.

The parser and the checker are those of the installed TypeScript, so a few answers differ between versions. [Known differences](./docs/known-differences.md) lists them.

### Asynchronous API

`typescript-bridge/async` has the shape of TypeScript 7.1's `typescript/async`: the API, program and checker methods return Promises. It runs the synchronous API underneath, so each call still blocks while TypeScript works. Methods of symbols and types answer synchronously.

```ts
import { API } from 'typescript-bridge/async'

await using api = new API({ cwd: process.cwd() })
await using program = await api.createProgram(['index.ts'], {})
const diagnostics = await program.getSemanticDiagnostics()
```

### JSON schemas

The tsconfig, jsconfig and Content Mapper schemas of TypeScript 7.1 are available at the same paths as in TypeScript 7.1, whatever TypeScript is installed:

```jsonc
{ "$schema": "./node_modules/typescript-bridge/schemas/tsconfig.schema.json" }
```

```ts
import schema from 'typescript-bridge/schemas/tsconfig.schema.json' with { type: 'json' }
```

## Requirements

- Node.js >= 16.20 (TypeScript 7 backends need Node.js 20.19, 22.12 or later)
- TypeScript `>=4.9 <7 || ~7.0 || >=7.1 <8` (peer dependency): the classic API of 4.9 to 6.x, 7.0, and 7.1 and later

The samples use `using` declarations, which need TypeScript 5.2 or later. With an older TypeScript, call `program.dispose()` and `api.close()` in a `finally` block instead. The type declarations compile on TypeScript 4.9 and later, with any `target`. From TypeScript 5.2 on they use `Symbol.dispose`, as TypeScript 7.1's own do, so `lib` needs `esnext.disposable` (or `esnext`) unless `@types/node` is installed.

Only stable releases are supported. A prerelease (beta, RC or nightly) of a version in that range still runs on the backend of its line, but npm does not match it against the peer range, so installing one needs `--legacy-peer-deps` or an `overrides` entry.

## Out of scope

The bridge will not do the following:

- custom transformers and TypeScript server plugins, which 7.1 no longer has
- the tsserver protocol, a language server, or a `tsc` replacement
- the `typescript/proto`, `typescript/vscode`, `typescript/wasm` and transport entries
- declaration bundling, a codemod runner, or conversion to ESTree
- new syntax or inference on old compilers (the parser and the checker are those of the installed TypeScript)

Code is written against the TypeScript 7.1 API and runs on older versions. Packages with similar names, such as `typescript-native-bridge`, go the other way and keep the old API on top of the new compiler. Choose based on which API you want to write against.

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for details.

## Contributors

Thanks to [all contributors](https://github.com/betterlib/typescript-bridge/graphs/contributors)!

<a href="https://github.com/betterlib/typescript-bridge/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=betterlib/typescript-bridge" alt="Contributors to typescript-bridge" />
</a>

## License

Distributed under the [Apache License 2.0](./LICENSE). The JSON schemas and the document URI conversion come from TypeScript 7.1; see [NOTICE](./NOTICE).
