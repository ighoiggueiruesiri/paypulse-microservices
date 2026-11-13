const crypto = require('crypto');
const Joi = require('joi');
const env = require('../config/env');

// The gateway puts the verified user id in x-user-id. No id = not called via the gateway.
function requireUser(req, res, next) {
  if (!req.headers['x-user-id']) {
    return res.status(401).json({ success: false, message: 'Missing user identity' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (req.headers['x-user-role'] !== 'admin') {
    return res.status(403).json({ success: false, message: 'Admin only' });
  }
  next();
}

// Only other services (holding the shared secret) may call internal routes.
function internalOnly(req, res, next) {
  const given = Buffer.from(String(req.headers['x-internal-secret'] || ''));
  const expected = Buffer.from(env.INTERNAL_SERVICE_SECRET);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(403).json({ success: false, message: 'Forbidden: internal only' });
  }
  next();
}

function validate(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: error.details.map((d) => d.message),
      });
    }
    req.body = value;
    next();
  };
}

// Money-moving requests must carry an Idempotency-Key header: one unique value per user action
// (e.g. a UUID made when the form opens). Sending the same key again never moves money twice.
function requireIdempotencyKey(req, res, next) {
  const key = req.headers['idempotency-key'];
  if (!key || !/^[A-Za-z0-9_-]{8,64}$/.test(key)) {
    return res.status(400).json({
      success: false,
      message: 'Idempotency-Key header is required: 8-64 characters (letters, digits, - or _). Use a new unique value for each new transfer or withdrawal, and reuse it only when retrying the same one.',
    });
  }
  req.idempotencyKey = key;
  next();
}

module.exports = { requireUser, requireAdmin, internalOnly, requireIdempotencyKey, validate, Joi };