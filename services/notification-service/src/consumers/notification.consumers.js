const { subscribe } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const { formatNaira } = require('../../../../shared/money');
const { upsertContact, notify } = require('../services/notification.service');

async function startConsumers() {
  // ── auth-events: remember the user's email, send welcome mail + OTP ──
  await subscribe('notification-service', 'notification-service-auth', TOPICS.AUTH, async ({ event, data }) => {
    if (event === 'user.registered') {
      await upsertContact(data);
      await notify({
        userId: data.userId,
        subject: 'Welcome to PayPulse!',
        body: `<h2>Welcome, ${data.firstName || 'there'}!</h2>
               <p>Your account is ready. Fund your wallet to start sending money.</p>`,
        dedupeKey: `welcome-${data.userId}`,
      });
    }

    if (event === 'otp.requested') {
      await upsertContact({ userId: data.userId, email: data.email, firstName: data.firstName });
      await notify({
        userId: data.userId,
        subject: 'Your PayPulse verification code',
        body: `<h2>Verification code</h2>
               <p>Your code is <strong style="font-size:24px">${data.otp}</strong></p>
               <p>It expires in 10 minutes.</p>`,
        dedupeKey: `otp-${data.userId}-${data.otp}`,
      });
    }
  });

  // ── payment-events: confirm money received ──
  await subscribe('notification-service', 'notification-service-payments', TOPICS.PAYMENTS, async ({ event, data }) => {
    if (event !== 'payment.succeeded') return;
    const amount = formatNaira(data.amount);
    const funding = data.purpose === 'wallet_funding';

    await notify({
      userId: data.userId,
      subject: funding ? `Wallet funded: ${amount}` : `Payment successful: ${amount}`,
      body: `<h2>${funding ? 'Your wallet has been funded' : 'Payment successful'}</h2>
             <p>Amount: <strong>${amount}</strong></p>
             <p>Reference: ${data.reference}</p>`,
      dedupeKey: `payment-${data.reference}`,
    });
  });

  // ── wallet-events: transfers and withdrawals ──
  await subscribe('notification-service', 'notification-service-wallet', TOPICS.WALLET, async ({ event, data }) => {
    const amount = data.amount !== undefined ? formatNaira(data.amount) : '';

    // Funding is already covered by payment.succeeded, so skip it here.
    if (event === 'wallet.credited' && data.source === 'transfer') {
      await notify({
        userId: data.userId,
        subject: `You received ${amount}`,
        body: `<h2>Money received</h2><p>${amount} was added to your wallet.</p>
               <p>New balance: ${formatNaira(data.balance)}</p>`,
        dedupeKey: `credit-${data.reference}`,
      });
    }

    if (event === 'wallet.debited' && data.source === 'transfer') {
      await notify({
        userId: data.userId,
        subject: `You sent ${amount}`,
        body: `<h2>Transfer sent</h2><p>${amount} left your wallet.</p>
               <p>New balance: ${formatNaira(data.balance)}</p>`,
        dedupeKey: `debit-${data.reference}`,
      });
    }

    if (event === 'withdrawal.requested') {
      await notify({
        userId: data.userId,
        subject: `Withdrawal requested: ${amount}`,
        body: `<h2>We received your withdrawal request</h2>
               <p>${amount} to ${data.bankName} account ending ${data.accountLast4}.</p>
               <p>Payouts are processed manually for now. Reference: ${data.reference}</p>`,
        dedupeKey: `wd-requested-${data.reference}`,
      });
    }

    if (event === 'withdrawal.completed') {
      await notify({
        userId: data.userId,
        subject: `Withdrawal paid: ${amount}`,
        body: `<h2>Your withdrawal has been paid</h2><p>${amount} was sent to your bank.</p>
               <p>Reference: ${data.reference}</p>`,
        dedupeKey: `wd-completed-${data.reference}`,
      });
    }

    if (event === 'withdrawal.rejected') {
      await notify({
        userId: data.userId,
        subject: `Withdrawal rejected: ${amount}`,
        body: `<h2>Your withdrawal could not be processed</h2>
               <p>${amount} has been returned to your wallet.</p>
               ${data.note ? `<p>Reason: ${data.note}</p>` : ''}<p>Reference: ${data.reference}</p>`,
        dedupeKey: `wd-rejected-${data.reference}`,
      });
    }
  });

  console.log('[Notification Consumer] Subscribed to auth, payment and wallet events');
}

module.exports = { startConsumers };
