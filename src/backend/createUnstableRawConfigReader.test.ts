import { expect, it } from 'vitest'
import { createUnstableRawConfigReader } from './createUnstableRawConfigReader'

it('reads every config once, however many paths of `extends` lead to it', () => {
  const levels = 12
  const reads: string[] = []
  const read = createUnstableRawConfigReader(
    (name) => name,
    (fileName) => {
      reads.push(fileName)
      const level = Number(/\d+/.exec(fileName)?.[0])
      const next = `${level + 1}.json`
      return level === levels ? { files: ['a.ts'] } : { extends: [next, next] }
    },
  )

  expect(read('0.json')).toMatchObject({ raw: { files: ['a.ts'] }, circularity: undefined })
  expect(reads).toHaveLength(levels + 1)
})
