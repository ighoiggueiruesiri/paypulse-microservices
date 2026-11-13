const express = require('express');
const mongoose = require('mongoose');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const openapi = require('./docs/openapi');
const requestLogger = require('../../../shared/requestLogger');
const { startConsumers } = require('./consumers/notification.consumers');
const { listForUser } = require('./services/notification.service');

const app = express();
app.use(express.json());
app.use(requestLogger('notification-service'));

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'notification-service' }));
app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { persistAuthorization: true } }));

// See the notifications that were sent to me
app.get('/api/notifications', async (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) return res.status(401).json({ success: false, message: 'Missing user identity' });
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    res.json({ success: true, data: await listForUser(userId, page, limit) });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Internal error' });
  }
});

async function start() {
  try {
    await mongoose.connect(env.MONGO_URI);
    console.log('Notification Service connected to MongoDB');

    await startConsumers();

    app.listen(env.PORT, () => {
      console.log(`Notification Service running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    });
  } catch (err) {
    console.error('Failed to start Notification Service:', err.message);
    process.exit(1);
  }
}

if (require.main === module) start();

module.exports = app;
