import { describe, expect, it } from 'vitest'
import type { CompilerOptions } from './compilerOptions'
import { toConfigJson } from './configJson'
import { ScriptTarget } from './enums'

// Callers without type checking can pass any value.
const convert = (options: Record<string, unknown>) => toConfigJson(options as CompilerOptions)

describe('toConfigJson', () => {
  it('spells valid values as in a tsconfig', () => {
    expect(convert({ target: ScriptTarget.ES2022, lib: ['lib.dom.d.ts', 'ES2022'] })).toEqual({
      target: 'es2022',
      lib: ['dom', 'es2022'],
    })
    expect(convert({ target: undefined, lib: undefined })).toEqual({})
  })

  it.each([
    [{ target: 'es2022' }, "'target': 'es2022'. Use the ScriptTarget enum."],
    [{ module: 'esnext' }, "'module': 'esnext'. Use the ModuleKind enum."],
    [
      { moduleResolution: 'bundler' },
      "'moduleResolution': 'bundler'. Use the ModuleResolutionKind enum.",
    ],
    [{ jsx: 'react' }, "'jsx': 'react'. Use the JsxEmit enum."],
    [{ newLine: 'lf' }, "'newLine': 'lf'. Use the NewLineKind enum."],
    [{ moduleDetection: 'auto' }, "'moduleDetection': 'auto'. Use the ModuleDetectionKind enum."],
    [{ jsx: 9 }, "'jsx': 9."],
    [{ lib: 'dom' }, "'lib': 'dom'. Use an array of names."],
    [{ lib: [1] }, "'lib': 1. Use names in the array."],
  ])('names the option when its value is not valid: %j', (options, message) => {
    expect(() => convert(options)).toThrow(
      new TypeError(`Invalid value for compiler option ${message}`),
    )
  })
})
