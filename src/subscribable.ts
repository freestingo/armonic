/** Something that tells others when it has changed. With `useSyncExternalStore`, React can follow it. */
export class Subscribable {
  readonly #listeners = new Set<() => void>();

  /** Calls the listener after every change, until the returned function is called. */
  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  protected announce() {
    for (const listener of this.#listeners) {
      listener();
    }
  }
}
