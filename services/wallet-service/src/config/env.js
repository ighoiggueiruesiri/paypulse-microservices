require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 4003,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/paypulse-wallet',
  INTERNAL_SERVICE_SECRET: process.env.INTERNAL_SERVICE_SECRET || 'internal-secret-change-me',
  KAFKA_BROKER: process.env.KAFKA_BROKER || 'localhost:9092',
};
