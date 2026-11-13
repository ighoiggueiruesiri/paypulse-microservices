const crypto = require('crypto');
const env = require('../config/env');

// Paystack signs the EXACT bytes it sends (HMAC-SHA512, keyed with your secret key).
// So we must hash the raw body. Re-creating it with JSON.stringify(req.body) can
// produce different bytes and a false "invalid signature".
// index.js saves the raw bytes on req.rawBody (see express.json({ verify })).
function verifyPaystackWebhook(req, res, next) {
  const signature = req.headers['x-paystack-signature'];
  if (!signature) {
    return res.status(401).json({ message: 'No signature provided' });
  }
  if (!req.rawBody) {
    return res.status(400).json({ message: 'Raw body unavailable' });
  }

  const hash = crypto
    .createHmac('sha512', env.PAYSTACK_SECRET_KEY)
    .update(req.rawBody)
    .digest('hex');

  // Timing-safe comparison so an attacker can't learn the hash byte by byte.
  const expected = Buffer.from(hash);
  const received = Buffer.from(String(signature));

  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    return res.status(401).json({ message: 'Invalid signature' });
  }

  next();
}

module.exports = { verifyPaystackWebhook };
