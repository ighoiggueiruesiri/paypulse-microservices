const jwt = require('jsonwebtoken');
const env = require('../config/env');

// Exact "METHOD /path" pairs that work without a token. Everything else under /api needs one.
const PUBLIC_ROUTES = new Set([
  'POST /api/auth/register',
  'POST /api/auth/login',
  'POST /api/auth/verify-otp',
  'POST /api/auth/resend-otp',
  'POST /api/auth/refresh-token',
  'GET /api/payments/callback',            // the customer's browser returns here from Paystack
  'POST /api/payments/webhook/paystack',   // Paystack's server calls this (checked by HMAC signature instead)
]);

function isPublic(req) {
  const path = req.originalUrl.split('?')[0].replace(/\/+$/, '');
  return PUBLIC_ROUTES.has(`${req.method} ${path}`);
}

function verifyJwt(req, res, next) {
  if (isPublic(req)) return next();

  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Missing or invalid Authorization header' });
  }

  try {
    const decoded = jwt.verify(header.slice(7), env.JWT_SECRET, { algorithms: ['HS256'] });

    // Verify once here, then tell the services who the user is.
    // (Spoofed copies of these headers were already deleted by stripSpoofedHeaders.)
    req.headers['x-user-id'] = String(decoded.id);
    req.headers['x-user-email'] = decoded.email || '';
    req.headers['x-user-role'] = decoded.role || 'user';
    next();
  } catch (err) {
    const message = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
    return res.status(401).json({ success: false, message });
  }
}

module.exports = { verifyJwt, isPublic };