const env = require('./config/env');

// Aggregated health: ask every instance of every service, report one answer.
// 200 = every service has at least one healthy instance. 503 = something is down.
async function checkTarget(target) {
  const start = Date.now();
  try {
    const res = await fetch(`${target}/health`, { signal: AbortSignal.timeout(2000) });
    return { target, status: res.ok ? 'up' : 'down', latencyMs: Date.now() - start };
  } catch (err) {
    return { target, status: 'down', latencyMs: Date.now() - start, error: err.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

function healthHandler(breaker) {
  return async (req, res) => {
    const names = Object.keys(env.services);
    const results = await Promise.all(
      names.map((n) => Promise.all(env.services[n].targets.map(checkTarget)))
    );

    const services = {};
    let allUp = true;
    names.forEach((name, i) => {
      const instances = results[i].map((r) => ({ ...r, circuit: breaker.state(r.target) }));
      const up = instances.some((r) => r.status === 'up');
      if (!up) allUp = false;
      services[name] = { status: up ? 'up' : 'down', instances };
    });

    res.status(allUp ? 200 : 503).json({
      service: 'api-gateway',
      status: allUp ? 'ok' : 'degraded',
      uptimeSeconds: Math.round(process.uptime()),
      services,
    });
  };
}

module.exports = { healthHandler };
