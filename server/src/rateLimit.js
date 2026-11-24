// Counts failed sign-ins per key (address + user name) inside a time window.
// In memory is enough: one server process.
export class AttemptLimiter {
  constructor(maxAttempts, windowSeconds) {
    this.max = maxAttempts;
    this.windowMs = windowSeconds * 1000;
    this.hits = new Map(); // key -> { count, first }
  }

  #fresh(key) {
    const entry = this.hits.get(key);
    if (entry && Date.now() - entry.first > this.windowMs) {
      this.hits.delete(key);
      return null;
    }
    return entry ?? null;
  }

  blocked(key) {
    const entry = this.#fresh(key);
    return !!entry && entry.count >= this.max;
  }

  fail(key) {
    const entry = this.#fresh(key);
    if (entry) entry.count += 1;
    else this.hits.set(key, { count: 1, first: Date.now() });
    if (this.hits.size > 5000) this.#sweep();
  }

  reset(key) {
    this.hits.delete(key);
  }

  #sweep() {
    for (const key of this.hits.keys()) this.#fresh(key);
  }
}
