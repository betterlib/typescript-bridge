// The prototype of an ordinary object has no prototype of its own. This also holds for objects of
// another realm, so it is asked instead of comparing with `Object.prototype`.
const isProtoKeyValue = (prototype: object | null) =>
  prototype !== null && Object.getPrototypeOf(prototype) !== null

/**
 * Copies parsed JSON into ordinary objects, in which a `__proto__` key is a property like any
 * other, as in the results of TypeScript 7.1.
 *
 * Classic TypeScript assigns the keys it reads, so that one replaces the prototype of the object,
 * whose values then read as if they were its own.
 */
export const toPlainJson = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map(toPlainJson)
  const prototype: object | null = Object.getPrototypeOf(value)
  const entries = isProtoKeyValue(prototype)
    ? [...Object.entries(value), ['__proto__', prototype] as const]
    : Object.entries(value)
  return Object.fromEntries(entries.map(([key, entry]) => [key, toPlainJson(entry)]))
}
