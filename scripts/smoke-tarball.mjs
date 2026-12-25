// Packs the package and uses it from a new project, as a consumer does: installs the tarball
// with each TypeScript version given as an argument, runs it through `exports` in both module
// formats, loads the schemas, and type-checks the declarations with skipLibCheck off.
// Run it with `npm run smoke:tarball -- 4.9 5.1 5.2 7.1` after `npm run build`.
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const versions = process.argv.slice(2)
if (versions.length === 0) throw new Error('Pass the TypeScript versions to install, such as 4.9.')
// Set when run through npm; calling npm-cli.js through node avoids a shell on Windows.
const npmCli = process.env.npm_execpath
if (npmCli === undefined) throw new Error('Run this script through `npm run smoke:tarball`.')

const repository = fileURLToPath(new URL('..', import.meta.url))
const workspace = mkdtempSync(join(tmpdir(), 'typescript-bridge-tarball-'))

// A failed command rejects with an error that Node.js prints with the command's output.
const node = async (args, cwd) => {
  const { stdout } = await promisify(execFile)(process.execPath, args, { cwd })
  return stdout
}
const npm = (args, cwd) => node([npmCli, ...args], cwd)

const files = {
  'index.ts': "export const count: number = 'one'\n",
  'sample.cjs': `const assert = require('node:assert/strict')
const { API } = require('typescript-bridge')
assert.equal(require('typescript-bridge/sync').API, API)
assert.equal(typeof require('typescript-bridge/async').API, 'function')
assert.equal(typeof require('typescript-bridge/ast').isIdentifier, 'function')
for (const schema of ['tsconfig', 'jsconfig', 'contentmapper']) {
  assert.equal(typeof require(\`typescript-bridge/schemas/\${schema}.schema.json\`), 'object')
}
const api = new API({ cwd: __dirname })
const program = api.createProgram(['index.ts'], {})
const codes = program.getSemanticDiagnostics().map(({ code }) => code)
assert.deepEqual(codes, [2322])
api.close()
console.log('cjs', api.bridge.backend.kind, api.bridge.backend.version, codes)
`,
  'sample.mjs': `import assert from 'node:assert/strict'
import { API } from 'typescript-bridge'
import { API as AsyncAPI } from 'typescript-bridge/async'
import { SyntaxKind } from 'typescript-bridge/ast'
import schema from 'typescript-bridge/schemas/tsconfig.schema.json' with { type: 'json' }

assert.equal(typeof schema, 'object')
assert.equal(typeof SyntaxKind.Identifier, 'number')
const api = new AsyncAPI({ cwd: import.meta.dirname })
const program = await api.createProgram(['index.ts'], {})
const codes = (await program.getSemanticDiagnostics()).map(({ code }) => code)
assert.deepEqual(codes, [2322])
await api.close()
console.log('esm', typeof API, codes)
`,
  // Uses every entry point, so their declarations are checked with skipLibCheck off.
  'consumer.ts': `import { API, ApproximationError, type Diagnostic } from 'typescript-bridge'
import { API as AsyncAPI } from 'typescript-bridge/async'
import { isIdentifier, type Node } from 'typescript-bridge/ast'
import { API as SyncAPI } from 'typescript-bridge/sync'

export const apis = [API, AsyncAPI, SyncAPI, ApproximationError]
export const codes = (diagnostics: readonly Diagnostic[]) => diagnostics.map(({ code }) => code)
export const identifiers = (nodes: readonly Node[]) => nodes.filter(isIdentifier)
`,
}

// node16 resolves through `exports`, node10 through `main` and `typesVersions`.
// Without @types/node, as the README states: from 5.2 on, `Symbol.dispose` needs its lib.
const tsconfig = (moduleResolution, version) => {
  const [major, minor] = version.split('.').map(Number)
  const hasDisposableLib = major > 5 || (major === 5 && minor >= 2)
  return JSON.stringify({
    compilerOptions: {
      strict: true,
      noEmit: true,
      skipLibCheck: false,
      types: [],
      lib: hasDisposableLib ? ['es2022', 'esnext.disposable'] : ['es2022'],
      module: moduleResolution === 'node16' ? 'node16' : 'commonjs',
      moduleResolution,
      // The lowest target the declarations support, where `#private` members would not compile.
      ...(moduleResolution === 'node16' ? {} : { target: 'es5' }),
      // 6.0 still supports node10 and es5, but reports them as deprecated.
      ...(major === 6 ? { ignoreDeprecations: '6.0' } : {}),
    },
    files: ['consumer.ts'],
  })
}

const checkVersion = async (version, tarball) => {
  const project = join(workspace, `typescript-${version}`)
  mkdirSync(project)
  writeFileSync(join(project, 'package.json'), '{ "private": true }\n')
  for (const [name, text] of Object.entries(files)) writeFileSync(join(project, name), text)
  writeFileSync(join(project, 'tsconfig.node16.json'), tsconfig('node16', version))
  writeFileSync(join(project, 'tsconfig.node10.json'), tsconfig('node', version))
  await npm(['install', '--no-audit', '--no-fund', tarball, `typescript@~${version}`], project)
  const cjs = await node(['sample.cjs'], project)
  const esm = await node(['sample.mjs'], project)
  const tsc = join(project, 'node_modules/typescript/bin/tsc')
  // TypeScript 7 removed node10 resolution.
  const resolutions = Number.parseInt(version, 10) < 7 ? ['node16', 'node10'] : ['node16']
  for (const resolution of resolutions)
    await node([tsc, '-p', `tsconfig.${resolution}.json`], project)
  console.log(`TypeScript ${version}\n${cjs}${esm}types ${resolutions.join(', ')} ok`)
}

const failures = []
try {
  // npm changed the shape of `pack --json` between releases, so the tarball is found on disk.
  const packed = join(workspace, 'packed')
  mkdirSync(packed)
  await npm(['pack', '--pack-destination', packed], repository)
  const tarball = join(packed, readdirSync(packed)[0])
  const pending = [...versions]
  const checkPending = async () => {
    for (let version = pending.shift(); version !== undefined; version = pending.shift()) {
      try {
        await checkVersion(version, tarball)
      } catch (error) {
        failures.push(new Error(`TypeScript ${version} failed`, { cause: error }))
      }
    }
  }
  await Promise.all(Array.from({ length: availableParallelism() }, checkPending))
} finally {
  rmSync(workspace, { recursive: true, force: true })
}
if (failures.length > 0) throw new AggregateError(failures, 'The tarball check failed.')
