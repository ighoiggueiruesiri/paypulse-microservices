require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 4002,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/paypulse-payments',
  // Paystack TEST secret key (starts with sk_test_). Dashboard > Settings > API Keys & Webhooks
  PAYSTACK_SECRET_KEY: process.env.PAYSTACK_SECRET_KEY || 'sk_test_xxxxx',
  // Where Paystack sends the customer's browser after they pay
  PAYSTACK_CALLBACK_URL: process.env.PAYSTACK_CALLBACK_URL || 'http://localhost:4000/api/payments/callback',
  WALLET_SERVICE_URL: process.env.WALLET_SERVICE_URL || 'http://localhost:4003',
  INTERNAL_SERVICE_SECRET: process.env.INTERNAL_SERVICE_SECRET || 'internal-secret-change-me',
  KAFKA_BROKER: process.env.KAFKA_BROKER || 'localhost:9092',
};
