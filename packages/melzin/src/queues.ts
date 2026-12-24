// Work done one piece after another under a key, and at once under different ones. The server reads
// the changes of one file in turn, as one that takes long to read would otherwise end after the next
// one, and put back what the file said before. A file that's slow to read holds no other back.

export class Queues {
  /** The last piece of work added under each key, resolved once it's done, however it went. */
  readonly #last = new Map<string, Promise<unknown>>()

  /** Does the work once all that was added before it under the same key is done, however that went. */
  add<T>(key: string, work: () => Promise<T>): Promise<T> {
    const result = (this.#last.get(key) ?? Promise.resolve()).then(work)
    this.#last.set(key, result.catch(() => {})) // the one who added it hears of an error
    return result
  }

  /** Resolves once all that was added under these keys until now is done, however it went. */
  async done(...keys: string[]): Promise<void> {
    await Promise.all(keys.map((key) => this.#last.get(key)))
  }
}
