require('dotenv').config();

// "http://a:4001,http://b:4001" -> ["http://a:4001", "http://b:4001"]
const list = (value, fallback) =>
  (value || fallback).split(',').map((s) => s.trim()).filter(Boolean);

module.exports = {
  PORT: process.env.PORT || 4000,
  JWT_SECRET: process.env.JWT_SECRET || 'your-secret-key-change-in-production', // same value as the Auth Service
  CORS_ORIGINS: list(process.env.CORS_ORIGINS, 'http://localhost:3000'),
  TRUST_PROXY: process.env.TRUST_PROXY || 'false', // set to 1 when behind ngrok / a load balancer

  REQUEST_TIMEOUT_MS: parseInt(process.env.REQUEST_TIMEOUT_MS) || 15000,
  RATE_LIMIT_MAX: parseInt(process.env.RATE_LIMIT_MAX) || 300,           // per IP per 15 min
  AUTH_RATE_LIMIT_MAX: parseInt(process.env.AUTH_RATE_LIMIT_MAX) || 20,  // login/register/otp per IP per 15 min

  BREAKER_FAILURES: parseInt(process.env.BREAKER_FAILURES) || 5,         // failures before the circuit opens
  BREAKER_COOLDOWN_MS: parseInt(process.env.BREAKER_COOLDOWN_MS) || 30000,

  // Each service can have several instances: comma-separated URLs are load balanced.
  services: {
    auth:          { prefix: '/api/auth',          targets: list(process.env.AUTH_SERVICE_URL,         'http://localhost:4001') },
    payments:      { prefix: '/api/payments',      targets: list(process.env.PAYMENT_SERVICE_URL,      'http://localhost:4002') },
    wallet:        { prefix: '/api/wallet',        targets: list(process.env.WALLET_SERVICE_URL,       'http://localhost:4003') },
    notifications: { prefix: '/api/notifications', targets: list(process.env.NOTIFICATION_SERVICE_URL, 'http://localhost:4004') },
  },
};
