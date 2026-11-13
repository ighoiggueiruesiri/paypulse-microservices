// Round-robin load balancer: request 1 -> instance A, 2 -> B, 3 -> A ...
// Instances whose circuit is open are skipped. If every instance is open, pick() returns null.
function createBalancer(targets, breaker) {
  let next = 0;
  return {
    pick() {
      for (let tried = 0; tried < targets.length; tried++) {
        const target = targets[next++ % targets.length];
        if (breaker.canRequest(target)) return target;
      }
      return null;
    },
  };
}

module.exports = { createBalancer };
