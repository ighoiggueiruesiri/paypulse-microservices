const rateLimit = require('express-rate-limit');
const env = require('../config/env');

const base = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: true,   // sends RateLimit-* headers
  legacyHeaders: false,
};

// Everyone, every route
const limiter = rateLimit({
  ...base,
  max: env.RATE_LIMIT_MAX,
  message: { success: false, message: 'Too many requests, please try again later.' },
});

// Much stricter for the routes attackers hammer (password guessing, OTP guessing, spam sign-ups)
const authLimiter = rateLimit({
  ...base,
  max: env.AUTH_RATE_LIMIT_MAX,
  message: { success: false, message: 'Too many attempts, please try again in 15 minutes.' },
});

module.exports = { limiter, authLimiter };
