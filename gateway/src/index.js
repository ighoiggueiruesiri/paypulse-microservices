const express = require('express');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const { CircuitBreaker } = require('./lib/circuitBreaker');
const { requestId, accessLog } = require('./middleware/requestId');
const { stripSpoofedHeaders, blockInternalPaths, securityHeaders, corsPolicy } = require('./middleware/security');
const { limiter, authLimiter } = require('./middleware/rateLimit');
const { verifyJwt } = require('./middleware/auth');
const { createServiceProxy } = require('./middleware/proxy');
const { healthHandler } = require('./health');
const { openApiHandler } = require('./docs');

const app = express();
const breaker = new CircuitBreaker({
  failureThreshold: env.BREAKER_FAILURES,
  cooldownMs: env.BREAKER_COOLDOWN_MS,
});

app.disable('x-powered-by');
if (env.TRUST_PROXY !== 'false') app.set('trust proxy', Number(env.TRUST_PROXY) || env.TRUST_PROXY);

// ─── 1. Every request: id, log, security headers, CORS, remove spoofed identity headers, rate limit ───
app.use(requestId);
app.use(accessLog);
app.use(securityHeaders);
app.use(corsPolicy);
app.use(stripSpoofedHeaders);
app.use(limiter);

// ─── 2. The gateway's own endpoints (not proxied) ───
app.get('/health', healthHandler(breaker));
app.get('/openapi.json', openApiHandler);
app.use('/docs', swaggerUi.serve, swaggerUi.setup(null, {
  swaggerOptions: { url: '/openapi.json', persistAuthorization: true },
}));

// ─── 3. Everything under /api: block internal paths, throttle sensitive routes, check the JWT ───
app.use('/api', blockInternalPaths);
app.use(['/api/auth/login', '/api/auth/register', '/api/auth/verify-otp', '/api/auth/resend-otp'], authLimiter);
app.use('/api', verifyJwt);

// ─── 4. Route to the right service (load balanced, with timeout and circuit breaker) ───
// NOTE: no body parser here. The proxy needs the raw request stream to forward it untouched
// (this is also what keeps Paystack's webhook signature valid).
for (const [name, service] of Object.entries(env.services)) {
  app.use(service.prefix, ...createServiceProxy(name, service, breaker));
}

// ─── 5. Anything else ───
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

if (require.main === module) {
  app.listen(env.PORT, () => {
    console.log(`API Gateway running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    for (const [name, s] of Object.entries(env.services)) {
      console.log(`  ${s.prefix.padEnd(20)} -> ${s.targets.join(', ')}   [${name}]`);
    }
  });
}

module.exports = app;