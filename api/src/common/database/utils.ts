/** Removes `undefined` values so a Drizzle `set()`/`update()` keeps only provided columns. */
export function withoutUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Partial<T>
}
