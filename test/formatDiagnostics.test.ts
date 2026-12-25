import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import * as asyncEntry from '../src/async'
import * as syncEntry from '../src/sync'
import {
  API,
  type Diagnostic,
  DiagnosticCategory,
  type FormatDiagnosticsHost,
  flattenDiagnosticMessage,
  formatDiagnostics,
  formatDiagnosticsWithColorAndContext,
  sortAndDeduplicateDiagnostics,
} from '../src/sync'

const fixtures = fileURLToPath(new URL('fixtures/', import.meta.url))
const versions = ['4.9', '5.9', '6.0', '7.0', '7.1'] as const
type Version = (typeof versions)[number]

const withLineFeeds = (text: string) => text.replaceAll('\r\n', '\n')

const tscOutput = async (version: Version, pretty: boolean) => {
  const tsc = fileURLToPath(
    new URL(`../node_modules/typescript-${version}/bin/tsc`, import.meta.url),
  )
  const args = [tsc, '-p', 'spans', '--noEmit', '--pretty', `${pretty}`]
  // tsc exits with an error code because the fixture has errors; the rejection carries its output.
  const { stdout } = await promisify(execFile)(process.execPath, args, { cwd: fixtures }).catch(
    (error: { stdout: string }) => error,
  )
  return withLineFeeds(stdout)
}

// Up to 6.0, tsc prints the message of related information below its source line. 7.x prints
// it next to the location, and so does the bridge on every version.
const withRelatedMessageByLocation = (output: string) =>
  output.replace(/^( {2}\S.*)\n((?: {4}.*\n){2}) {4}(\w.*)\n/gm, '$1 - $3\n$2')

const semanticDiagnosticsOf = (api: API) => {
  const { fileNames, options } = api.parseConfigFile('spans/tsconfig.json')
  const program = api.createProgram(fileNames, options)
  return { program, diagnostics: program.getSemanticDiagnostics() }
}

const openAPI = (version: Version) =>
  new API({ cwd: fixtures, typescript: `typescript-${version}` })

it.each(versions)(
  'formats diagnostics as its own tsc prints them on TypeScript %s',
  async (version) => {
    const output = await tscOutput(version, true)
    const [errors = '', summary] = output.split(/(?=\n\nFound \d+ errors)/)
    expect(summary).toContain('Found 6 errors')

    using api = openAPI(version)
    const { program, diagnostics } = semanticDiagnosticsOf(api)
    expect(withLineFeeds(formatDiagnosticsWithColorAndContext(diagnostics, program))).toBe(
      withRelatedMessageByLocation(errors),
    )
    const shuffled = [...diagnostics, ...diagnostics].reverse()
    expect(sortAndDeduplicateDiagnostics(shuffled)).toEqual(diagnostics)
  },
)

it('formats diagnostics without colors as tsc --pretty false prints them', async () => {
  using api = openAPI('7.1')
  const { program, diagnostics } = semanticDiagnosticsOf(api)
  expect(withLineFeeds(formatDiagnostics(diagnostics, program))).toBe(await tscOutput('7.1', false))
})

const host: FormatDiagnosticsHost = {
  getCurrentDirectory: () => '/project',
  getCanonicalFileName: (fileName) => fileName.toLowerCase(),
  getNewLine: () => '\r\n',
}

const diagnostic = (overrides: Partial<Diagnostic>): Diagnostic => ({
  pos: -1,
  end: -1,
  code: 1,
  category: DiagnosticCategory.Error,
  text: 'Head.',
  ...overrides,
})

it('formats a diagnostic without a location', () => {
  expect(formatDiagnostics([diagnostic({})], host)).toBe('error TS1: Head.\r\n')
})

it('uses the source of a diagnostic, its category and the host for file names', () => {
  const located = diagnostic({
    source: 'LINT',
    category: DiagnosticCategory.Warning,
    fileName: '/PROJECT/src/a.ts',
    startPosition: { line: 0, character: 4 },
  })
  expect(formatDiagnostics([located], host)).toBe('src/a.ts(1,5): warning LINT1: Head.\r\n')
})

it('indents each level of a message chain', () => {
  const chained = diagnostic({
    messageChain: [
      diagnostic({ text: 'Cause.', messageChain: [diagnostic({ text: 'Root.' })] }),
      diagnostic({ text: 'Other cause.' }),
    ],
  })
  expect(flattenDiagnosticMessage(chained, '\n')).toBe('Head.\n  Cause.\n    Root.\n  Other cause.')
})

it('keeps diagnostics that differ only in their details', () => {
  const plain = diagnostic({})
  const detailed = diagnostic({ messageChain: [diagnostic({ text: 'Cause.' })] })
  expect(sortAndDeduplicateDiagnostics([plain, detailed, plain])).toEqual([detailed, plain])
})

it('exports the same functions from the asynchronous entry', () => {
  expect(asyncEntry).toMatchObject({
    flattenDiagnosticMessage: syncEntry.flattenDiagnosticMessage,
    formatDiagnostics: syncEntry.formatDiagnostics,
    formatDiagnosticsWithColorAndContext: syncEntry.formatDiagnosticsWithColorAndContext,
    sortAndDeduplicateDiagnostics: syncEntry.sortAndDeduplicateDiagnostics,
  })
})
