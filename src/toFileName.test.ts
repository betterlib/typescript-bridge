import { resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toFileName } from './toFileName'

const toForwardSlashes = (fileName: string) => fileName.split(sep).join('/')
const currentDirectory = resolve('/project/current')
const absoluteDirectory = toForwardSlashes(currentDirectory)

describe('toFileName', () => {
  it('resolves relative names against the current directory', () => {
    expect(toFileName('a.ts', currentDirectory)).toBe(`${absoluteDirectory}/a.ts`)
    expect(toFileName('sub/../a.ts', currentDirectory)).toBe(`${absoluteDirectory}/a.ts`)
  })

  it('normalizes absolute names', () => {
    expect(toFileName(`${absoluteDirectory}/sub/../a.ts`, currentDirectory)).toBe(
      `${absoluteDirectory}/a.ts`,
    )
    expect(toFileName(`${absoluteDirectory}/./a.ts`, currentDirectory)).toBe(
      `${absoluteDirectory}/a.ts`,
    )
  })

  it('keeps a leading double slash', () => {
    expect(toFileName('//server/share/sub/../a.ts', currentDirectory)).toBe('//server/share/a.ts')
    expect(toFileName({ uri: 'file://server/share/sub/../a.ts' }, currentDirectory)).toBe(
      '//server/share/a.ts',
    )
  })

  it('leaves virtual names alone', () => {
    expect(toFileName('^/untitled/../a.ts', currentDirectory)).toBe('^/untitled/../a.ts')
  })

  it('treats a document URI like the file name it decodes to', () => {
    expect(toFileName({ uri: 'file:///project/a.ts' }, currentDirectory)).toBe(
      toFileName('/project/a.ts', currentDirectory),
    )
  })
})
