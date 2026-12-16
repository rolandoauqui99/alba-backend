/** Lets one part of the interface ask something of another without either knowing the other. */
export function createSignal<T = void>() {
  const listeners = new Set<(value: T) => void>();
  return {
    emit(value: T): void { listeners.forEach((listener) => listener(value)); },
    subscribe(listener: (value: T) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
