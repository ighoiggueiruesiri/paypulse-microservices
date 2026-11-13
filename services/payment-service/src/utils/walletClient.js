const axios = require('axios');
const env = require('../config/env');

const walletAPI = axios.create({
  baseURL: env.WALLET_SERVICE_URL || 'http://localhost:4003',
  headers: {
    'x-internal-secret': env.INTERNAL_SERVICE_SECRET,
    'Content-Type': 'application/json',
  },
});

async function debitForOrder({ userId, amount, reference, description }) {
  const response = await walletAPI.post('/api/wallet/internal/debit', {
    userId,
    amount,
    reference,
    source: 'purchase',
    description,
  }, {
    headers: { 'Idempotency-Key': reference },
  });
  return response.data;
}

async function reverse({ userId, amount, originalReference, description }) {
  const response = await walletAPI.post('/api/wallet/internal/reverse', {
    userId,
    amount,
    originalReference,
    description,
  });
  return response.data;
}

module.exports = { debitForOrder, reverse };
