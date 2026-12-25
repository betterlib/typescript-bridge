import { expect, it } from 'vitest'
import type { Diagnostic } from '../diagnostic'
import { DiagnosticCategory } from '../enums'
import { withoutVirtualConfigName } from './unstableBackend'

it('removes only the generated config name from nested diagnostic texts and locations', () => {
  const name = '/project/__typescript_bridge_unique__.tsconfig.json'
  const generatedBaseName = '__typescript_bridge_unique__.tsconfig.json'
  const message = (text: string): Diagnostic => ({
    code: 18003,
    category: DiagnosticCategory.Error,
    pos: -1,
    end: -1,
    text,
  })
  const fromGeneratedConfig = {
    ...message(`In '${generatedBaseName}'.`),
    fileName: name,
    pos: 0,
    end: 1,
    startPosition: { line: 0, character: 0 },
    endPosition: { line: 0, character: 1 },
    sourceLines: [{ line: 0, text: '{}' }],
  }
  const fromRealConfig = {
    ...message("In '/project/base.json'."),
    fileName: '/project/base.json',
    pos: 1,
    end: 2,
  }
  const diagnostic = {
    ...message(`Config '${name}'.`),
    messageChain: [{ ...fromGeneratedConfig, messageChain: [message(`From '${name}'.`)] }],
    relatedInformation: [fromRealConfig, fromGeneratedConfig],
  }
  const original = structuredClone(diagnostic)
  expect(withoutVirtualConfigName(diagnostic, name)).toStrictEqual({
    ...message("Config ''."),
    messageChain: [{ ...message("In ''."), messageChain: [message("From ''.")] }],
    relatedInformation: [fromRealConfig, message("In ''.")],
  })
  expect(diagnostic).toEqual(original)
})
