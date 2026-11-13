const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const env = require('./config/env');
const authRoutes = require('./routes/auth.routes');
const openapi = require('./docs/openapi');
const requestLogger = require('../../../shared/requestLogger');
const { connectProducer } = require('../../../shared/eventBus');

const app = express();

app.use(cors());
app.use(express.json());
app.use(requestLogger('auth-service'));

// Health check endpoint
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'auth-service' }));

app.get('/openapi.json', (req, res) => res.json(openapi));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { persistAuthorization: true } }));

// Mount auth routes
app.use('/api/auth', authRoutes);

async function start() {
  try {
    await mongoose.connect(env.MONGO_URI);
    console.log('Auth Service connected to MongoDB');

    await connectProducer('auth-service');
    console.log('Auth Service connected to Kafka');

    app.listen(env.PORT, () => {
      console.log(`Auth Service running on port ${env.PORT}  (docs: http://localhost:${env.PORT}/docs)`);
    });
  } catch (err) {
    console.error('Failed to start Auth Service:', err.message);
    process.exit(1);
  }
}

if (require.main === module) start();

module.exports = app;
