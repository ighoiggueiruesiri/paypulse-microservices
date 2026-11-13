require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 4004,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/paypulse-notification',
  KAFKA_BROKER: process.env.KAFKA_BROKER || 'localhost:9092',

  // Leave SMTP_USER / SMTP_PASS empty in development: an Ethereal test inbox is
  // created automatically and a preview link for every email is printed in this terminal.
  SMTP_HOST: process.env.SMTP_HOST || 'smtp.ethereal.email',
  SMTP_PORT: parseInt(process.env.SMTP_PORT) || 587,
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  EMAIL_FROM: process.env.EMAIL_FROM || 'PayPulse <noreply@paypulse.test>',
};
