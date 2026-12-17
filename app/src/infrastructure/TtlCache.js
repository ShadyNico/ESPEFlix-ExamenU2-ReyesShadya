/** Caché en memoria con expiración, usada para las consultas de estadísticas. */
export class TtlCache {
  #map = new Map();

  constructor(ttlMs = 60_000) {
    this.ttlMs = ttlMs;
  }

  async getOrLoad(key, loader) {
    const hit = this.#map.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
    const value = await loader();
    this.#map.set(key, { value, expires: Date.now() + this.ttlMs });
    return value;
  }

  clear() {
    const n = this.#map.size;
    this.#map.clear();
    return n;
  }
}
