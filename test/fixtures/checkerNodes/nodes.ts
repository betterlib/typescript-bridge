import type { Remote } from './remote'
import * as remoteModule from './remote'

export interface Box<T extends string = 'x'> {
  value: T
  readonly [name: string]: unknown
}
export interface Numbered {
  [index: number]: Box
  'quoted-name': string
}
export declare namespace Outer {
  namespace Inner {
    interface Shown<A> {
      a: A
    }
    const item: number
    function run(): void
    enum Color {
      Red = 1,
      'Light Blue' = 2,
    }
  }
}
export type Mapped<in out T> = { readonly [K in keyof T]?: T[K] }
export type Conditional<T> = T extends (infer U extends string)[] ? U : never
export type Listed<T extends (string | number)[], U extends (new () => T)[] = []> = [T, U]
export type Reading<out A extends object, in B = A> = (b: B) => A

export declare const shown: Outer.Inner.Shown<Box<'q'>>
export declare const mapped: Mapped<{ a: 1 }>
export declare const generic: <T>(value: Mapped<T>, other: Conditional<T>) => T[keyof T]
export declare const tuple: readonly [first: string, second?: number, ...rest: boolean[]]
export declare const template: `a${string}b${number}c`
export declare const union: 'a' | -1 | 2n | null | undefined
export declare const remote: Remote<number>
export declare const imported: import('./remote').Space.Shown
export declare const unique: unique symbol
export declare const constructed: abstract new <T>(value: T) => Holder<T>
export declare const classType: typeof Holder
export declare const spaceType: typeof remoteModule
export declare function readSpace(value: typeof remoteModule): typeof remoteModule
export declare const color: Outer.Inner.Color.Red
export declare const functions: ((this: Date, ...rest: string[]) => asserts this is Date)[]
export const values = {
  a: 1,
  'b-c': 'text',
  3: true as const,
  method<Q>(value?: Q) {
    return value
  },
  get accessor() {
    return 1
  },
  optional: undefined as undefined | string,
}

export abstract class Holder<T> {
  constructor(
    public parameter: T,
    private second = 1,
  ) {}
  protected static text?: string
  abstract self(): this
  read(options: { deep: T } = { deep: this.parameter }): T {
    return options.deep
  }
}

export declare function many<T extends object = {}, U = T[]>(
  this: Date,
  first: T,
  { b, c: [d], ...others }: { b: U; c: [string]; e: 1 },
  optional?: number,
  ...rest: (string | null)[]
): first is T

export declare function overloaded<A>(value: A): A
export declare function overloaded<A, B extends A>(value: A, other: B): B
export interface Merged<T> {
  first: T
}
export interface Merged<T> {
  second: T
  method<M>(value: M): T
}
export class Generic<T> {
  method<M>(value: M) {
    return value
  }
}
export const arrow = <T,>(value: T) => value

export function inside(argument: string, defaulted = 1) {
  interface Local {
    argument: string
  }
  const local: Local = { argument }
  return [local, defaulted] as const
}

export interface Handler<T> {
  (value: T, { inner = 1, list: [head] }: { inner?: number; list: T[] }, optional?: T, ...rest: T[]): void
}
export declare const handled: Handler<string>
export const iterator = Symbol.iterator
export declare const descriptor: PropertyDescriptor
