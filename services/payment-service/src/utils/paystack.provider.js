const axios = require('axios');
const env = require('../config/env');

const paystackAPI = axios.create({
  baseURL: 'https://api.paystack.co',
  timeout: 15000,
  headers: {
    Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
    'Content-Type': 'application/json',
  },
});

// Paystack puts its own error text in response.data.message. Surface it.
function explain(err) {
  const message = err.response?.data?.message || err.message;
  return new Error(`Paystack: ${message}`);
}

async function initializeTransaction({ email, amount, reference, metadata }) {
  try {
    const response = await paystackAPI.post('/transaction/initialize', {
      email,
      amount, // Paystack expects kobo
      reference,
      metadata,
      callback_url: env.PAYSTACK_CALLBACK_URL,
    });
    return response.data.data; // { authorization_url, reference, access_code }
  } catch (err) {
    throw explain(err);
  }
}

async function verifyTransaction(reference) {
  try {
    const response = await paystackAPI.get(`/transaction/verify/${encodeURIComponent(reference)}`);
    return response.data.data; // { status, amount, reference, channel, ... }
  } catch (err) {
    throw explain(err);
  }
}

module.exports = { initializeTransaction, verifyTransaction };
