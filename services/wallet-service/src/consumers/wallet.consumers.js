const { subscribe } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const walletService = require('../services/wallet.service');

// Kafka messages are handled "at least once", and eventBus drops a message whose
// handler throws. So we retry a few times before giving up. The ledger's unique
// `reference` makes retries safe: money can never be credited twice.
async function withRetry(label, fn, attempts = 4) {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      console.error(`[Wallet Consumer] ${label} failed (attempt ${i}/${attempts}): ${err.message}`);
      if (i === attempts) {
        // A real system would publish to a "dead letter" topic and alert someone.
        console.error(`[Wallet Consumer] GIVING UP on ${label}. Needs manual reconciliation.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
}

async function startConsumers() {
  // A new user signed up -> give them a wallet.
  // (Each subscription gets its own group id: one consumer group per topic.)
  await subscribe('wallet-service', 'wallet-service-auth', TOPICS.AUTH, async ({ event, data }) => {
    if (event !== 'user.registered') return;
    await withRetry(`create wallet for ${data.userId}`, () => walletService.ensureWallet(data.userId));
    console.log(`[Wallet Consumer] Wallet ready for user ${data.userId}`);
  });

  // A payment succeeded -> if it was a wallet top-up, credit the wallet.
  // Wallet-paid orders also publish payment.succeeded; those must NOT be credited.
  await subscribe('wallet-service', 'wallet-service-payments', TOPICS.PAYMENTS, async ({ event, data }) => {
    if (event !== 'payment.succeeded' || data.purpose !== 'wallet_funding') return;

    await withRetry(`credit funding ${data.reference}`, async () => {
      const result = await walletService.credit({
        userId: data.userId,
        amount: data.amount,
        source: 'funding',
        reference: `FUND-${data.reference}`,
        description: 'Wallet funding',
        metadata: { paymentReference: data.reference, channel: data.channel },
      });
      console.log(result.replay
        ? `[Wallet Consumer] ${data.reference} already credited, skipped`
        : `[Wallet Consumer] Credited ${data.amount} kobo to ${data.userId}. Balance: ${result.balance}`);
    });
  });

  console.log('[Wallet Consumer] Subscribed to auth-events and payment-events');
}

module.exports = { startConsumers };
