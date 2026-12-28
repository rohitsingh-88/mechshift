/** Minimal publish/subscribe hub. The simulation emits; view, audio and UI listen. */
export class EventBus {
  #handlers = new Map();
  on(type, fn) {
    if (!this.#handlers.has(type)) this.#handlers.set(type, new Set());
    this.#handlers.get(type).add(fn);
    return () => this.#handlers.get(type).delete(fn);
  }
  emit(type, data) {
    this.#handlers.get(type)?.forEach((fn) => fn(data));
  }
}
