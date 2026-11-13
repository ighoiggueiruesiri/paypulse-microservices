const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const paymentRoutes = require('./routes/payment.routes');
const openapi = require('./docs/openapi');
const requestLogger = require('../../../shared/requestLogger');
const { connectProducer } = require('../../../shared/eventBus');

const app = express();

app.use(cors());
// `verify` keeps the untouched request bytes on req.rawBody.
// Paystack's webhook signature is computed over those exact bytes.
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(requestLogger('payment-service'));

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'payment-service' }));
app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { persistAuthorization: true } }));
app.use('/api/payments', paymentRoutes);

async function start() {
  try {
    await mongoose.connect(env.MONGO_URI);
    console.log('Payment Service connected to MongoDB');

    await connectProducer('payment-service');

    app.listen(env.PORT, () => {
      console.log(`Payment Service running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    });
  } catch (err) {
    console.error('Failed to start Payment Service:', err.message);
    process.exit(1);
  }
}

if (require.main === module) start();

module.exports = app;
