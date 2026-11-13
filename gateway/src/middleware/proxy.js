const { createProxyMiddleware } = require('http-proxy-middleware');
const { createBalancer } = require('../lib/balancer');
const env = require('../config/env');

// Builds the two pieces of middleware for one service:
//   1. guard  - picks a healthy instance (load balancing + circuit breaker)
//   2. proxy  - forwards the request there, with a timeout, and reports success/failure
function createServiceProxy(name, service, breaker) {
  const balancer = createBalancer(service.targets, breaker);

  function guard(req, res, next) {
    const target = balancer.pick();
    if (!target) {
      res.setHeader('Retry-After', Math.ceil(env.BREAKER_COOLDOWN_MS / 1000));
      return res.status(503).json({
        success: false,
        message: `${name} service is temporarily unavailable. Please retry shortly.`,
        requestId: req.id,
      });
    }
    req._upstream = target;
    next();
  }

  const proxy = createProxyMiddleware({
    target: service.targets[0],           // required by the library; the real target is chosen by `router`
    router: (req) => req._upstream,
    changeOrigin: true,
    xfwd: true,                           // adds x-forwarded-for / -proto / -host
    proxyTimeout: env.REQUEST_TIMEOUT_MS, // max wait for the service to answer -> error handler below replies 504
    // (do NOT also set `timeout`: that kills the client's socket instead of letting us send a clean 504)
    onProxyRes: (proxyRes, req) => {
      // A 5xx means the service is struggling. 4xx is the caller's fault, not a service failure.
      if (proxyRes.statusCode >= 500) breaker.failure(req._upstream);
      else breaker.success(req._upstream);
    },
    onError: (err, req, res) => {
      breaker.failure(req._upstream);
      if (res.headersSent) return res.end();
      const timedOut = err.code === 'ECONNRESET' || err.code === 'ETIMEDOUT' || err.code === 'ESOCKETTIMEDOUT';
      res.writeHead(timedOut ? 504 : 502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: false,
        message: timedOut ? `${name} service took too long to respond` : `${name} service is unreachable`,
        requestId: req.id,
      }));
    },
  });

  return [guard, proxy];
}

module.exports = { createServiceProxy };
