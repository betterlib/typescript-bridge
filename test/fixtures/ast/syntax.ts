/// <reference lib="es2020" />
import defaultValue, { named as renamed, type OnlyType } from './other'
import * as namespace from './other'
import type { Another } from './other'
export { renamed as reexported }
export * from './other'
export default class Base<T extends object = {}> implements Another {
  static readonly count = 1
  private value?: string
  protected definite!: number
  public accessor auto = 0
  #secret = 'hidden'
  constructor(public readonly field: T) {}
  get secret() {
    return this.#secret
  }
  set secret(next: string) {
    this.#secret = next
  }
  method?<U>(input: U): U | undefined
  async *stream(): AsyncGenerator<number> {
    yield* [1, 2]
  }
}

/** Documented function. */
export function declared(this: unknown, first: number, ...rest: readonly string[]): asserts first is 1 {
  if (!first) throw new Error(`bad ${first} value ${rest.length}!`)
}

export const arrow = async <K extends keyof Base<object>>(key: K, flag = true) => {
  const { a, b: [c, ...d] = [], ...e } = { a: 1, b: [2, 3] } as unknown as Record<string, any>
  let counter = 0
  counter++
  --counter
  const negated = -counter + ~counter + +!flag
  const typeOfKey = typeof key
  void (await Promise.resolve(key))
  delete e.x
  for (const item of d) if (item) continue
  for (const name in e) break
  for (let i = 0; i < 2; i += 1) {}
  while (false) {}
  do {} while (false)
  label: switch (counter) {
    case 0:
      break label
    default:
  }
  try {
    new Base({})?.method?.<number>(1)!
  } catch {
  } finally {
  }
  return [a, c, negated, typeOfKey, 0x1f, 1_000, 10n, /re[g]x/gi, 'single', "double", `head${1}middle${2}tail`, `head\u{1F600}${1}middle\u{1F600}${2}tail\u{1F600}`, '\u{1F600}'] as const
}

export enum Color {
  Red = 1,
  Green = Red << 1,
}
export const enum Flags {
  None,
}
declare module 'ambient' {
  export const value: number
}
export namespace Outer.Inner {
  export type Alias = string
}
declare global {
  interface Window {
    extra?: unknown
  }
}

export interface Shape<in out T> extends Another {
  readonly [key: string]: unknown
  (call: number): void
  new (construct: string): Shape<T>
  optional?(): void
}

export type Mapped<T> = { readonly [K in keyof T as `get${string & K}`]-?: () => T[K] }
export type Conditional<T> = T extends (infer U)[] ? U : T extends Promise<infer V extends string> ? V : never
export type Tuple = [first: string, second?: number, ...rest: boolean[]]
export type Operators = keyof typeof arrow | unique symbol | readonly string[]
export type Query = import('./other').Another & typeof import('./other')
export type Literal = 'a' | 1 | -1 | true | null | undefined | void | object
export type Template = `prefix-${number}`
export type Predicate = (value: unknown) => value is string
export type Construct = abstract new () => object
const satisfied = { key: 1 } satisfies Record<string, number>
const asserted = <string>(<unknown>'value')
export { satisfied, asserted }
export = undefined
