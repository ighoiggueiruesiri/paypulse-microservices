const crypto = require('crypto');
const Wallet = require('../models/wallet.model');
const LedgerEntry = require('../models/ledgerEntry.model');
const { publishEvent } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const { withNaira } = require('../../../../shared/money');

// An error that carries an HTTP status so routes can reply correctly.
class WalletError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function randomId() {
  return crypto.randomBytes(4).toString('hex');
}

// Create the wallet if it doesn't exist. upsert is atomic, so two parallel
// calls can never create two wallets for the same user.
async function ensureWallet(userId) {
  return Wallet.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId, balance: 0, currency: 'NGN' } },
    { upsert: true, new: true }
  );
}

// Has this reference been processed before? (idempotency)
function findReplay(reference) {
  return LedgerEntry.findOne({ reference });
}

// Publishing must never break a money movement that already succeeded.
async function safePublish(event, data) {
  try {
    await publishEvent(TOPICS.WALLET, event, data);
  } catch (err) {
    console.error(`[Wallet] Could not publish ${event}:`, err.message);
  }
}

/**
 * The one function that changes a balance.
 *
 * 1. Replay check: same `reference` twice = same result, money moves once.
 * 2. ONE atomic database update changes the balance. For debits the filter
 *    includes `balance >= amount`, so two simultaneous requests can never spend
 *    the same money (the second finds no matching wallet and fails).
 * 3. Write the immutable ledger entry. If that fails, undo step 2.
 *
 * (We avoid multi-document transactions on purpose: they need a MongoDB replica
 * set, which a beginner's local MongoDB isn't. The atomic filter + undo gives
 * the same safety for this case.)
 */
async function applyMovement({ userId, type, amount, source, reference, description, transferGroupId, metadata, silent = false }) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new WalletError('Amount must be a positive whole number of kobo');
  }

  const replay = await findReplay(reference);
  if (replay) return { replay: true, entry: replay, balance: replay.balanceAfter };

  await ensureWallet(userId);

  const delta = type === 'debit' ? -amount : amount;
  const filter = type === 'debit'
    ? { userId, isActive: true, balance: { $gte: amount } }
    : { userId };

  const wallet = await Wallet.findOneAndUpdate(filter, { $inc: { balance: delta } }, { new: true });

  if (!wallet) {
    const current = await Wallet.findOne({ userId });
    if (current && !current.isActive) throw new WalletError('Wallet is inactive', 403);
    throw new WalletError('Insufficient balance', 400);
  }

  let entry;
  try {
    entry = await LedgerEntry.create({
      walletId: wallet._id,
      userId,
      type,
      amount,
      balanceBefore: wallet.balance - delta,
      balanceAfter: wallet.balance,
      reference,
      transferGroupId: transferGroupId || null,
      source,
      description: description || '',
      metadata: metadata || {},
    });
  } catch (err) {
    // Ledger write failed: put the balance back so the books stay correct.
    await Wallet.updateOne({ userId }, { $inc: { balance: -delta } });
    if (err.code === 11000) {
      // Someone else processed the same reference at the same moment: that's a replay.
      const existing = await findReplay(reference);
      return { replay: true, entry: existing, balance: existing.balanceAfter };
    }
    throw err;
  }

  if (!silent) {
    await safePublish(type === 'credit' ? 'wallet.credited' : 'wallet.debited', {
      userId, amount, balance: wallet.balance, reference, source,
    });
  }

  return { replay: false, entry, balance: wallet.balance };
}

const credit = (args) => applyMovement({ ...args, type: 'credit' });
const debit = (args) => applyMovement({ ...args, type: 'debit' });

// Send money from one wallet to another: debit sender, credit receiver.
// If the credit fails, the sender is refunded.
async function transfer({ fromUserId, toUserId, amount, description, idempotencyKey }) {
  if (fromUserId === toUserId) throw new WalletError('You cannot transfer to yourself');

  const receiver = await Wallet.findOne({ userId: toUserId });
  if (!receiver) throw new WalletError('Recipient wallet not found', 404);

  // Same user + same key = same transfer. A double click or a retry lands on the same references.
  const transferGroupId = `TRF-${fromUserId}-${idempotencyKey}`;

  const sent = await debit({
    userId: fromUserId, amount, source: 'transfer',
    reference: `${transferGroupId}-D`, transferGroupId,
    description: description || `Transfer to ${toUserId}`,
    metadata: { toUserId },
  });

  if (sent.replay) {
    // The key was used before. It must be for the very same transfer, otherwise it's a client mistake.
    if (sent.entry.amount !== amount || (sent.entry.metadata && sent.entry.metadata.toUserId !== toUserId)) {
      throw new WalletError('This Idempotency-Key was already used for a different transfer. Use a new key.', 409);
    }
    // The first attempt was already undone, so don't pay the receiver now.
    if (await findReplay(`${transferGroupId}-R`)) {
      throw new WalletError('Transfer failed and was reversed', 500);
    }
  }

  try {
    // Safe to run again on a replay: a reference that already exists is skipped.
    await credit({
      userId: toUserId, amount, source: 'transfer',
      reference: `${transferGroupId}-C`, transferGroupId,
      description: description || `Transfer from ${fromUserId}`,
    });
  } catch (err) {
    await credit({
      userId: fromUserId, amount, source: 'reversal',
      reference: `${transferGroupId}-R`, transferGroupId,
      description: 'Transfer failed, amount returned',
    });
    throw new WalletError('Transfer failed and was reversed', 500);
  }

  return { transferGroupId, senderBalance: sent.balance, replay: sent.replay };
}

// Undo an earlier debit (used by the Payment Service if an order fails after paying).
async function reverseDebit({ originalReference, description }) {
  const original = await LedgerEntry.findOne({ reference: originalReference, type: 'debit' });
  if (!original) throw new WalletError('Original debit not found', 404);

  return credit({
    userId: original.userId,
    amount: original.amount,
    source: 'reversal',
    reference: `${originalReference}-REV`,
    description: description || `Reversal of ${originalReference}`,
  });
}

async function getBalance(userId) {
  const wallet = await ensureWallet(userId);
  return withNaira({ balance: wallet.balance, currency: wallet.currency }, ['balance']);
}

async function getHistory(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;
  const [entries, total] = await Promise.all([
    LedgerEntry.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    LedgerEntry.countDocuments({ userId }),
  ]);
  return {
    entries: entries.map((e) => withNaira(e, ['amount', 'balanceBefore', 'balanceAfter'])),
    total, page, pages: Math.ceil(total / limit),
  };
}

module.exports = {
  WalletError, ensureWallet, credit, debit, transfer, reverseDebit, getBalance, getHistory, safePublish,
};