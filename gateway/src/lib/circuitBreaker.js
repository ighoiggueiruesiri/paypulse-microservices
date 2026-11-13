// A circuit breaker protects a failing service (and the gateway) from piling up doomed requests.
//
//   CLOSED     normal. Requests flow. Failures are counted.
//   OPEN       too many failures in a row. Requests are rejected instantly (503) for a cooldown.
//   HALF-OPEN  cooldown over. ONE probe request is let through.
//                 probe works  -> CLOSED again
//                 probe fails  -> OPEN again
//
// One breaker state is kept per upstream URL, so one bad instance doesn't block healthy ones.
class CircuitBreaker {
  constructor({ failureThreshold, cooldownMs }) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
    this.targets = new Map();
  }

  _get(target) {
    if (!this.targets.has(target)) {
      this.targets.set(target, { failures: 0, openedAt: null, probeAt: null });
    }
    return this.targets.get(target);
  }

  state(target) {
    const s = this._get(target);
    if (!s.openedAt) return 'closed';
    return Date.now() - s.openedAt >= this.cooldownMs ? 'half-open' : 'open';
  }

  // May a request be sent to this target right now?
  canRequest(target) {
    const s = this._get(target);
    if (!s.openedAt) return true;
    if (Date.now() - s.openedAt < this.cooldownMs) return false;
    // half-open: allow a single probe at a time (a lost probe expires after one more cooldown)
    if (!s.probeAt || Date.now() - s.probeAt >= this.cooldownMs) {
      s.probeAt = Date.now();
      return true;
    }
    return false;
  }

  success(target) {
    const s = this._get(target);
    s.failures = 0;
    s.openedAt = null;
    s.probeAt = null;
  }

  failure(target) {
    const s = this._get(target);
    s.failures += 1;
    s.probeAt = null;
    if (s.openedAt || s.failures >= this.failureThreshold) {
      s.openedAt = Date.now();
    }
  }
}

module.exports = { CircuitBreaker };
