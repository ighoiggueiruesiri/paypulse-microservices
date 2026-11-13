const express = require('express');
const mongoose = require('mongoose');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const walletRoutes = require('./routes/wallet.routes');
const openapi = require('./docs/openapi');
const requestLogger = require('../../../shared/requestLogger');
const { connectProducer } = require('../../../shared/eventBus');
const { startConsumers } = require('./consumers/wallet.consumers');

const app = express();
app.use(express.json());
app.use(requestLogger('wallet-service'));

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'wallet-service' }));
app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { persistAuthorization: true } }));
app.use('/api/wallet', walletRoutes);

async function start() {
  try {
    await mongoose.connect(env.MONGO_URI);
    console.log('Wallet Service connected to MongoDB');

    await connectProducer('wallet-service');
    await startConsumers();

    app.listen(env.PORT, () => {
      console.log(`Wallet Service running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    });
  } catch (err) {
    console.error('Failed to start Wallet Service:', err.message);
    process.exit(1);
  }
}

if (require.main === module) start();

module.exports = app;
