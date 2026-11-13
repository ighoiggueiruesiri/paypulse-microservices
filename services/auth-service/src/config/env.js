require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 4001,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/paypulse-auth',
  JWT_SECRET: process.env.JWT_SECRET || 'your-secret-key-change-in-production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '15m',
  REFRESH_SECRET: process.env.REFRESH_SECRET || 'your-refresh-secret',
  REFRESH_EXPIRES_IN: process.env.REFRESH_EXPIRES_IN || '7d',
  KAFKA_BROKER: process.env.KAFKA_BROKER || 'localhost:9092',
};
