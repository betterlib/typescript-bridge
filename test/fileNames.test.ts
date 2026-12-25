import { resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { API } from '../src/sync'

const versions = ['4.9', '5.9', '6.0', '7.0', '7.1'] as const
const toForwardSlashes = (fileName: string) => fileName.split(sep).join('/')
const currentDirectory = resolve('/project/current')
const absoluteDirectory = toForwardSlashes(currentDirectory)

describe.each(versions)('absolute file names on TypeScript %s', (version) => {
  it('preserves the order and duplicates of normalized root file names', () => {
    using api = new API({ cwd: currentDirectory, typescript: `typescript-${version}` })
    using program = api.createProgram(['b.ts', 'a.ts', './b.ts'], { noLib: true })
    expect(program.getRootFileNames()).toEqual([
      `${absoluteDirectory}/b.ts`,
      `${absoluteDirectory}/a.ts`,
      `${absoluteDirectory}/b.ts`,
    ])
  })

  it('normalizes .. segments in root file names', () => {
    using api = new API({ cwd: currentDirectory, typescript: `typescript-${version}` })
    using program = api.createProgram([`${absoluteDirectory}/sub/../a.ts`], { noLib: true })
    expect(program.getRootFileNames()).toEqual([`${absoluteDirectory}/a.ts`])
  })
})
