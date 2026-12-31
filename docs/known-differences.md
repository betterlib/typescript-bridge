# Known differences between TypeScript versions

The bridge gives every TypeScript version the API of TypeScript 7.1. The parser, the type checker and the module resolution are still those of the installed version, so newer syntax and inference are not available on older versions, and some answers differ. This page lists the differences that we know of.

Options that the installed version cannot take are not listed here. The bridge reports them at runtime, as described under [Approximations](../README.md#approximations).

## Programs and options

| Topic | Versions | Behavior |
| --- | --- | --- |
| Package `exports` with `module: CommonJS` | 4.9 to 5.9 | `moduleResolution: bundler` needs an ES module setting on these versions, so the bridge uses `node10` and records an approximation. `node10` does not read `exports`, so an import such as `pkg/feature` can fail with TS2307. |
| `moduleResolution: NodeNext` without `module` | 4.9, 5.0 | No error. Later versions report TS5110. |
| `/// <reference no-default-lib="true"/>` | 4.9 to 5.9 | The file counts as a default library and keeps the real one out of the program. From 6.0 on, the directive has no effect. |
| `paths` from `parseConfigFile` | 4.9 to 6.0 | The paths are absolute. On 7.0 and 7.1 they stay as written, next to `pathsBasePath`. |
| `parseCommandLine` with an empty `--types ''` | 4.9 to 6.0 | Reports TS6044. 7.1 does not. |
| `parseCommandLine` with a `--maxNodeModuleJsDepth` that is not a number | 4.9 to 6.0 | No error. 7.1 reports TS6044. |
| A tsconfig whose root is a list with an empty `files`, such as `[{ "files": [] }]` | 7.0, 7.1 | `parseConfigFile` throws a panic of TypeScript itself ([microsoft/TypeScript#65079](https://github.com/microsoft/TypeScript/issues/65079)). On 7.0, `parseJsonConfigFileContent` does too. Other versions return the errors TS5092 and TS18002. The API stays usable after the panic. |

## Diagnostics

| Topic | Versions | Behavior |
| --- | --- | --- |
| Suggestion TS6133 for an import that is not used at all | 4.9 to 6.0 | Covers the whole import declaration. On 7.0 and 7.1 it covers only the name. |
| Text below TS6059, for a file outside `rootDir` | 7.0 | Says that the file is part of the `files` list. 7.1 says that it is a root file. |
| Text below TS5055, for an output that would overwrite an input | 7.0 | Lacks the advice of 7.1 to create a tsconfig (TS5068). |

## Syntax trees

| Topic | Versions | Behavior |
| --- | --- | --- |
| `NodeFlags.ContainsThis` | 4.9 to 5.9 | Missing on functions and class members that use `this`. |
| `NodeFlags.HasJSDoc` in TypeScript files | 4.9 to 6.0 | Missing when the comment is on the same line as the token before it, as in `{ /** a */ b: 1 }`. |
| `NodeFlags.Unreachable` | 4.9 to 5.9 | Missing on statements after a `return` or `throw`. |
| Declaration files for other extensions, such as `style.d.css.ts` | 4.9 | Parsed as an ordinary TypeScript file. |
| Text that starts with a number such as `.5` | 7.0, 7.1 | `getSourceFile` and `createSourceFile` throw a panic of TypeScript itself. |
| `createSourceFile` with a declaration file name and a `scriptKind` other than `TS` | 7.0 | The file does not count as a declaration file. |
| Half of a surrogate pair in the text given to `createSourceFile` | 7.0, 7.1 | 7.0 reads it as U+FFFD. 7.1 throws an error. |
| `commonJsModuleIndicator` | 4.9 to 7.0 | Missing when the only export has a parenthesized key, as in `exports[("a")] = 1`. |

## Checker

| Topic | Versions | Behavior |
| --- | --- | --- |
| Order of union members, in `getTypes()` and in printed types | 4.9 to 5.9 | Mostly the order in which the checker first met the types. From 6.0 on, the order does not depend on that. |
| `NodeHandle.path` on Windows | 7.0, 7.1 | In lower case. Older versions keep the case of the file name. |
| Symbols, types and signatures after `program.dispose()` | 7.1 | Their methods throw an error of TypeScript itself, such as `snapshot 1 not found`. On other versions the message is `This program has been disposed.` |

## Differences that we plan to remove

These have an open issue:

- Construct signatures print without `new` on 4.9 to 6.0 ([#45](https://github.com/betterlib/typescript-bridge/issues/45)).
- JavaScript files lack the type nodes that 7.1 creates from JSDoc on 4.9 to 6.0 ([#52](https://github.com/betterlib/typescript-bridge/issues/52)).
- Some nodes that the checker builds differ from 7.1 ([#161](https://github.com/betterlib/typescript-bridge/issues/161)).

If you find another difference, please [open an issue](https://github.com/betterlib/typescript-bridge/issues/new/choose).
