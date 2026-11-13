const crypto = require('crypto');
const PaymentTransaction = require('../models/paymentTransaction.model');
const paystack = require('../utils/paystack.provider');
const walletClient = require('../utils/walletClient');
const { publishEvent } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const { withNaira } = require('../../../../shared/money');

function generateReference() {
  return `PAY-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

// What we show to API callers: no raw gateway blob, and amounts in naira too.
function present(txn) {
  const plain = withNaira(txn, ['amount']);
  delete plain.gatewayResponse;
  delete plain.__v;
  return plain;
}

async function initialize({ userId, email, amount, provider, purpose, metadata }) {
  const reference = generateReference();

  // Save a pending record first, so we always know about every attempt.
  const txn = await PaymentTransaction.create({
    userId, reference, provider, purpose, amount, customerEmail: email, metadata,
  });

  // Ask Paystack for a checkout page.
  let result;
  try {
    result = await paystack.initializeTransaction({
      email, amount, reference, metadata: { userId, purpose, ...metadata },
    });
  } catch (err) {
    txn.status = 'failed';
    txn.failureReason = err.message;
    await txn.save();
    throw err;
  }

  txn.gatewayReference = result.reference;
  await txn.save();

  return withNaira({
    reference: txn.reference,
    amount: txn.amount,
    authorizationUrl: result.authorization_url,
    accessCode: result.access_code,
  }, ['amount']);
}

/**
 * Ask Paystack what really happened, then update our record.
 * Safe to call any number of times (from the callback, the webhook, or by hand).
 *   success  -> final. Published exactly once.
 *   pending  -> customer hasn't finished paying yet. We do NOT mark it failed.
 *   failed   -> Paystack says it failed. A retry on the same checkout can still succeed later.
 */
async function verify(reference, { userId } = {}) {
  const txn = await PaymentTransaction.findOne({ reference });
  // Hide other people's transactions: same message as "doesn't exist".
  if (!txn || (userId && txn.userId !== userId)) throw new Error('Transaction not found');

  if (txn.status === 'success') {
    return { status: 'success', message: 'Payment already verified', transaction: present(txn) };
  }
  if (txn.provider === 'wallet') {
    return { status: txn.status, message: 'Wallet payment', transaction: present(txn) };
  }

  const data = await paystack.verifyTransaction(reference);

  if (data.status === 'success') {
    // Security check: did they pay what we asked for?
    if (data.amount !== txn.amount) {
      txn.needsReview = true;
      txn.failureReason = `Amount mismatch: expected ${txn.amount}, Paystack reports ${data.amount}`;
      txn.gatewayResponse = data;
      await txn.save();
      return { status: 'review', message: 'Amount mismatch. Flagged for manual review, wallet not credited.', transaction: present(txn) };
    }

    // Claim it atomically: if the webhook and the callback arrive together,
    // only ONE of them wins and publishes the event.
    const claimed = await PaymentTransaction.findOneAndUpdate(
      { reference, status: { $ne: 'success' } },
      { $set: { status: 'success', channel: data.channel, gatewayResponse: data, failureReason: null } },
      { new: true }
    );

    if (claimed) {
      await publishEvent(TOPICS.PAYMENTS, 'payment.succeeded', {
        userId: claimed.userId,
        amount: claimed.amount,
        reference: claimed.reference,
        purpose: claimed.purpose,
        provider: claimed.provider,
        channel: claimed.channel,
      });
    }
    const fresh = claimed || (await PaymentTransaction.findOne({ reference }));
    return { status: 'success', message: 'Payment verified', transaction: present(fresh) };
  }

  if (data.status === 'failed' || data.status === 'reversed') {
    txn.status = data.status === 'reversed' ? 'reversed' : 'failed';
    txn.failureReason = data.gateway_response || 'Payment not successful';
    txn.gatewayResponse = data;
    await txn.save();
    return { status: 'failed', message: txn.failureReason, transaction: present(txn) };
  }

  // 'abandoned' / 'ongoing' / 'pending': the customer isn't done. Leave it pending.
  return { status: 'pending', message: `Payment not completed yet (Paystack status: ${data.status})`, transaction: present(txn) };
}

async function handlePaystackWebhook(eventData) {
  if (eventData.event !== 'charge.success') return;

  const reference = eventData.data && eventData.data.reference;
  const txn = await PaymentTransaction.findOne({ reference });
  if (!txn || txn.status === 'success') return;

  // Never trust the webhook body alone: confirm with Paystack's API.
  await verify(reference);
}

class PaymentError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/**
 * Pay from the wallet balance. Needs an idempotency key (one per user action), so a double
 * click or a retry can never charge twice:
 *   - same user + same key  = same payment (the reference is built from them)
 *   - the wallet's own ledger refuses a reference it has already processed
 *   - only ONE request can flip the record pending -> success, so the event is published once
 */
async function payWithWallet({ userId, email, amount, relatedEntity, idempotencyKey }) {
  const reference = `PAY-${userId}-${idempotencyKey}`;

  let txn;
  let created = true;
  try {
    txn = await PaymentTransaction.create({
      userId, reference, provider: 'wallet', purpose: 'order_payment', amount,
      customerEmail: email || 'unknown@paypulse.local', metadata: { relatedEntity },
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    // We have seen this key before.
    created = false;
    txn = await PaymentTransaction.findOne({ reference });
    if (txn.amount !== amount || (txn.metadata && txn.metadata.relatedEntity !== relatedEntity)) {
      throw new PaymentError('This Idempotency-Key was already used for a different payment. Use a new key.', 409);
    }
    if (txn.status === 'success') return { status: 'success', replay: true, transaction: present(txn) };
    if (txn.status === 'failed') {
      throw new PaymentError(`${txn.failureReason || 'Payment failed'} (this key already failed; use a new Idempotency-Key to try again)`, 400);
    }
    // still pending: the first request may have died half way. Fall through and finish it.
  }

  try {
    // Synchronous call: we need the answer NOW (is there enough money?).
    // Safe to repeat: the wallet skips a reference it has already processed.
    await walletClient.debitForOrder({
      userId, amount, reference, description: `Payment for ${relatedEntity}`,
    });
  } catch (err) {
    if (!err.response) {
      // Timeout or network error: we do NOT know if the wallet took the money. Don't say "failed".
      throw new PaymentError('Could not confirm the payment with the wallet. Do not pay again: retry the SAME request with the SAME Idempotency-Key.', 502);
    }
    const reason = err.response.data?.message || err.message;
    if (!created) throw new PaymentError('This payment is still being processed. Retry shortly with the same Idempotency-Key.', 409);
    await PaymentTransaction.updateOne({ reference, status: 'pending' }, { status: 'failed', failureReason: reason });
    throw new PaymentError(reason, 400);
  }

  // Only the request that wins this switch publishes the event.
  const won = await PaymentTransaction.findOneAndUpdate({ reference, status: 'pending' }, { status: 'success' }, { new: true });
  if (won) {
    await publishEvent(TOPICS.PAYMENTS, 'payment.succeeded', {
      userId, amount, reference, purpose: won.purpose, provider: 'wallet',
    });
  }
  const finalTxn = won || (await PaymentTransaction.findOne({ reference }));
  return { status: 'success', replay: !created, transaction: present(finalTxn) };
}

async function getMyTransactions(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    PaymentTransaction.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    PaymentTransaction.countDocuments({ userId }),
  ]);
  return { transactions: items.map(present), total, page, pages: Math.ceil(total / limit) };
}

module.exports = { initialize, verify, handlePaystackWebhook, payWithWallet, getMyTransactions, PaymentError };