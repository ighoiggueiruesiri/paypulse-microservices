const express = require('express');
const Joi = require('joi');
const router = express.Router();
const paymentService = require('../services/payment.service');
const { verifyPaystackWebhook } = require('../middleware/webhookVerify');
const { validate } = require('../middleware/validate');
const { formatNaira } = require('../../../../shared/money');

const initializeSchema = Joi.object({
  amount: Joi.number().integer().min(10000).required(), // kobo. minimum ₦100
  provider: Joi.string().valid('paystack').default('paystack'),
  purpose: Joi.string().valid('wallet_funding', 'order_payment').required(),
  email: Joi.string().email().optional(),
  metadata: Joi.object().optional(),
});

const walletPaySchema = Joi.object({
  amount: Joi.number().integer().min(1).required(), // kobo
  relatedEntity: Joi.string().max(100).required(),
});

// Money-moving requests carry an Idempotency-Key: one unique value per user action.
function requireIdempotencyKey(req, res, next) {
  const key = req.headers['idempotency-key'];
  if (!key || !/^[A-Za-z0-9_-]{8,64}$/.test(key)) {
    return res.status(400).json({
      success: false,
      message: 'Idempotency-Key header is required: 8-64 characters (letters, digits, - or _). Use a new unique value for each new payment, and reuse it only when retrying the same one.',
    });
  }
  req.idempotencyKey = key;
  next();
}

function requireUser(req, res, next) {
  if (!req.headers['x-user-id']) {
    return res.status(401).json({ success: false, message: 'Missing user identity' });
  }
  next();
}

// ─── Start a payment (needs a logged-in user) ───
router.post('/initialize', requireUser, validate(initializeSchema), async (req, res) => {
  try {
    const result = await paymentService.initialize({
      userId: req.headers['x-user-id'],
      email: req.body.email || req.headers['x-user-email'],
      amount: req.body.amount,
      provider: req.body.provider,
      purpose: req.body.purpose,
      metadata: req.body.metadata,
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ─── Check a payment (owner only) ───
router.get('/verify/:reference', requireUser, async (req, res) => {
  try {
    const result = await paymentService.verify(req.params.reference, { userId: req.headers['x-user-id'] });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ─── Paystack sends the customer's BROWSER here after paying (public, no JWT) ───
// Safe to be public: it only asks Paystack for the truth and returns the outcome.
router.get('/callback', async (req, res) => {
  const reference = req.query.reference || req.query.trxref;
  if (!reference) return res.status(400).json({ success: false, message: 'reference is required' });

  try {
    const result = await paymentService.verify(String(reference));
    const txn = result.transaction;

    if (req.accepts(['html', 'json']) === 'html') {
      const ok = result.status === 'success';
      return res.status(200).send(
        `<!doctype html><meta charset="utf-8"><title>Payment ${result.status}</title>
         <body style="font-family:system-ui;max-width:420px;margin:12vh auto;text-align:center">
         <h1>${ok ? '✅ Payment successful' : result.status === 'pending' ? '⏳ Payment not completed' : '❌ Payment ' + result.status}</h1>
         <p>${formatNaira(txn.amount)}</p><p><code>${txn.reference}</code></p>
         <p>${ok ? 'Your wallet will be credited in a moment. You can close this page.' : result.message}</p></body>`
      );
    }
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ─── Paystack webhook (no JWT: protected by the HMAC signature instead) ───
router.post('/webhook/paystack', verifyPaystackWebhook, async (req, res) => {
  try {
    await paymentService.handlePaystackWebhook(req.body);
  } catch (err) {
    console.error('Webhook processing error:', err.message);
  }
  // Always answer 200 to a correctly signed webhook, otherwise Paystack keeps retrying.
  res.sendStatus(200);
});

// ─── Pay with wallet balance ───
router.post('/wallet-pay', requireUser, requireIdempotencyKey, validate(walletPaySchema), async (req, res) => {
  try {
    const result = await paymentService.payWithWallet({
      userId: req.headers['x-user-id'],
      email: req.headers['x-user-email'],
      amount: req.body.amount,
      relatedEntity: req.body.relatedEntity,
      idempotencyKey: req.idempotencyKey,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(err.status || 400).json({ success: false, message: err.message });
  }
});

// ─── My payment history ───
router.get('/my-transactions', requireUser, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    res.json({ success: true, data: await paymentService.getMyTransactions(req.headers['x-user-id'], page, limit) });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = router;