const cors = require('cors');
const helmet = require('helmet');
const env = require('../config/env');

// Headers that only the gateway (or another trusted service) may set.
// A client could send "x-user-id: <someone else>" and pretend to be them, so we
// delete these from every incoming request. verifyJwt then sets the real values.
const TRUSTED_HEADERS = ['x-user-id', 'x-user-email', 'x-user-role', 'x-internal-secret'];

function stripSpoofedHeaders(req, res, next) {
  for (const h of TRUSTED_HEADERS) delete req.headers[h];
  next();
}

// Internal routes (service-to-service) must never be reachable from the internet,
// even though the services would still ask for the shared secret.
function blockInternalPaths(req, res, next) {
  let path;
  try {
    path = decodeURIComponent(req.path).toLowerCase();
  } catch {
    return res.status(400).json({ success: false, message: 'Malformed URL' });
  }
  if (/(^|\/)internal(\/|$)/.test(path.replace(/\/{2,}/g, '/'))) {
    return res.status(404).json({ success: false, message: 'Route not found' });
  }
  next();
}

// Security headers (no CSP: this gateway serves JSON, plus Swagger UI which needs inline scripts)
const securityHeaders = helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
});

// CORS: which browser origins may call the API
const corsPolicy = cors({
  origin: env.CORS_ORIGINS.includes('*') ? true : env.CORS_ORIGINS,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-request-id', 'Idempotency-Key'],
  exposedHeaders: ['x-request-id', 'RateLimit-Remaining', 'Retry-After'],
  maxAge: 600,
});

module.exports = { stripSpoofedHeaders, blockInternalPaths, securityHeaders, corsPolicy };