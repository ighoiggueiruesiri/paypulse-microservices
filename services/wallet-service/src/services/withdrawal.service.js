const Withdrawal = require('../models/withdrawal.model');
const walletService = require('./wallet.service');
const { WalletError, safePublish, getBalance } = walletService;
const { money, formatNaira, withNaira } = require('../../../../shared/money');

const MIN_WITHDRAWAL_KOBO = 10000; // ₦100

function present(w) {
  return withNaira(w, ['amount']);
}

/**
 * User asks to withdraw. Automated bank payout is not integrated yet, so:
 *   1. the money is taken out of the wallet right away (so it can't be spent twice),
 *   2. a withdrawal record is saved with status "pending_manual",
 *   3. the response tells the caller a MANUAL payment is required.
 */
async function requestWithdrawal({ userId, amount, bank, narration, idempotencyKey }) {
  if (amount < MIN_WITHDRAWAL_KOBO) {
    throw new WalletError(`Minimum withdrawal is ${formatNaira(MIN_WITHDRAWAL_KOBO)}`);
  }

  // Same user + same key = same withdrawal, so a double click can't hold the money twice.
  const reference = `WDR-${userId}-${idempotencyKey}`;

  // Step 1: hold the money. Throws "Insufficient balance" if there isn't enough.
  const held = await walletService.debit({
    userId, amount, source: 'withdrawal', reference,
    description: `Withdrawal ${reference}`, silent: true,
  });

  if (held.replay) {
    if (held.entry.amount !== amount) {
      throw new WalletError('This Idempotency-Key was already used for a different withdrawal. Use a new key.', 409);
    }
    const existing = await Withdrawal.findOne({ reference });
    // The first request has taken the money but hasn't saved the record yet.
    if (!existing) throw new WalletError('This withdrawal is still being processed. Retry in a moment with the same key.', 409);
    return buildResponse(existing, await getBalance(userId), true);
  }

  // Step 2: record the request. If this fails, give the money back.
  let withdrawal;
  try {
    withdrawal = await Withdrawal.create({ userId, reference, amount, bank, narration });
  } catch (err) {
    await walletService.credit({
      userId, amount, source: 'reversal', reference: `${reference}-REV`,
      description: 'Withdrawal could not be recorded', silent: true,
    });
    throw err;
  }

  await safePublish('withdrawal.requested', {
    userId, reference, amount, bankName: bank.bankName, accountLast4: bank.accountNumber.slice(-4),
  });

  // Step 3: tell the caller what happens next.
  return buildResponse(withdrawal, await getBalance(userId), false);
}

// The same payload for a first request and for a repeated one (read back from the saved record).
function buildResponse(withdrawal, balance, replay) {
  const { reference, amount, bank, narration } = withdrawal;
  return {
    replay,
    withdrawal: present(withdrawal),
    manualPayment: {
      required: true,
      status: 'pending_manual',
      instruction: `Automated payout is not enabled yet. Operations must manually pay ${formatNaira(amount)} to the account below, then mark this withdrawal as paid.`,
      payTo: bank,
      amount: money(amount),
      paymentReference: reference,
      narration: narration || `PayPulse withdrawal ${reference}`,
      nextSteps: [
        `Pay ${formatNaira(amount)} to ${bank.accountName} (${bank.bankName}, ${bank.accountNumber}) using your bank app.`,
        `Then an admin calls PATCH /api/wallet/withdrawals/${reference}/complete with the bank's transfer reference.`,
        `If the payout cannot be made, an admin calls PATCH /api/wallet/withdrawals/${reference}/reject and the money returns to the wallet.`,
      ],
    },
    wallet: balance,
  };
}

async function listMyWithdrawals(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Withdrawal.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Withdrawal.countDocuments({ userId }),
  ]);
  return { withdrawals: items.map(present), total, page, pages: Math.ceil(total / limit) };
}

// Admin: filter by status (default: everything waiting for a manual payout)
async function listForAdmin(status = 'pending_manual', page = 1, limit = 50) {
  const skip = (page - 1) * limit;
  const filter = status === 'all' ? {} : { status };
  const [items, total] = await Promise.all([
    Withdrawal.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit),
    Withdrawal.countDocuments(filter),
  ]);
  return { withdrawals: items.map(present), total, page, pages: Math.ceil(total / limit) };
}

// Admin: the manual payout was made.
async function markPaid({ reference, adminId, payoutReference, note }) {
  const w = await Withdrawal.findOneAndUpdate(
    { reference, status: 'pending_manual' },
    { status: 'paid', processedBy: adminId, processedAt: new Date(), payoutReference, note },
    { new: true }
  );
  if (!w) throw new WalletError('No pending withdrawal with that reference', 404);

  await safePublish('withdrawal.completed', {
    userId: w.userId, reference, amount: w.amount, payoutReference,
  });
  return present(w);
}

// Admin: the payout can't be made. Claim the request first (so "paid" and
// "rejected" can't both happen), then return the money.
async function reject({ reference, adminId, note }) {
  const w = await Withdrawal.findOneAndUpdate(
    { reference, status: 'pending_manual' },
    { status: 'rejected', processedBy: adminId, processedAt: new Date(), note },
    { new: true }
  );
  if (!w) throw new WalletError('No pending withdrawal with that reference', 404);

  try {
    await walletService.credit({
      userId: w.userId, amount: w.amount, source: 'reversal', reference: `${reference}-REV`,
      description: `Withdrawal ${reference} rejected`, silent: true,
    });
  } catch (err) {
    // Money was not returned: reopen the request so an admin can retry.
    await Withdrawal.updateOne({ reference }, { status: 'pending_manual', processedBy: null, processedAt: null });
    throw err;
  }

  await safePublish('withdrawal.rejected', {
    userId: w.userId, reference, amount: w.amount, note: note || '',
  });
  return present(w);
}

module.exports = { requestWithdrawal, listMyWithdrawals, listForAdmin, markPaid, reject, MIN_WITHDRAWAL_KOBO };