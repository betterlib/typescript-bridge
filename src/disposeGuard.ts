/**
 * Tracks whether a resource was released, so that every method of a disposed
 * program or API fails loudly instead of returning stale results.
 */
export const createDisposeGuard = (what: string) => {
  let disposed = false
  const ensureAlive = () => {
    if (disposed) throw new Error(`This ${what} has been disposed.`)
  }
  return {
    get disposed() {
      return disposed
    },
    ensureAlive,
    /** Makes a method throw once the resource was released. */
    alive:
      <A extends unknown[], R>(method: (...args: A) => R) =>
      (...args: A) => {
        ensureAlive()
        return method(...args)
      },
    /** Returns `false` when already disposed, so the caller releases the resource only once. */
    markDisposed: () => {
      const first = !disposed
      disposed = true
      return first
    },
  }
}

export type DisposeGuard = ReturnType<typeof createDisposeGuard>
