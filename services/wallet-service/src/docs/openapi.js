const { headerSecuritySchemes, asUser, asAdmin, json, reply, obj, str, int, standardErrors } = require('../../../../shared/openapi');

const money = { amount: 500000, amountNaira: 5000 };
const bank = { bankName: 'GTBank', accountNumber: '0123456789', accountName: 'Ada Obi' };

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'PayPulse Wallet Service',
    version: '1.0.0',
    description: 'Balances, ledger history, transfers and withdrawals. Amounts are in **kobo** (100 kobo = ₦1). Every response also carries the naira value in a matching `...Naira` field.',
  },
  servers: [{ url: 'http://localhost:4003' }],
  tags: [{ name: 'Wallet' }, { name: 'Withdrawals' }, { name: 'Admin' }, { name: 'Internal', description: 'Service-to-service only. Never exposed by the gateway.' }],
  components: {
    securitySchemes: {
      ...headerSecuritySchemes,
      InternalSecret: { type: 'apiKey', in: 'header', name: 'x-internal-secret', description: 'Shared secret between services' },
    },
  },
  paths: {
    '/api/wallet/balance': {
      get: {
        tags: ['Wallet'], summary: 'My balance', security: asUser,
        responses: { 200: reply('Balance', { success: true, data: { balance: 1250050, balanceNaira: 12500.5, currency: 'NGN' } }), 401: standardErrors[401] },
      },
    },
    '/api/wallet/history': {
      get: {
        tags: ['Wallet'], summary: 'My ledger history (newest first)', security: asUser,
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } }],
        responses: {
          200: reply('Ledger entries', { success: true, data: { entries: [{ type: 'credit', source: 'funding', amount: 500000, amountNaira: 5000, balanceBefore: 0, balanceBeforeNaira: 0, balanceAfter: 500000, balanceAfterNaira: 5000, reference: 'FUND-PAY-1731-ab12cd34' }], total: 1, page: 1, pages: 1 } }),
        },
      },
    },
    '/api/wallet/transfer': {
      post: {
        tags: ['Wallet'], summary: 'Send money to another user\'s wallet', security: asUser,
        parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', minLength: 8, maxLength: 64, example: 'a3f1c9d2-7b4e-4c1a-9e55-0d2f6b8a1c77' }, description: 'One unique value per user action (a UUID made when the form opens). Send the SAME value to retry the same request: the money moves once and you get the original result back. Use a NEW value for a new request.' }],
        requestBody: json(obj({ toUserId: str('665f1c2e9b1d8a0099999999'), amount: int(100000, 'kobo (100000 = ₦1,000)'), description: str('Lunch') }, ['toUserId', 'amount']), { toUserId: '665f1c2e9b1d8a0099999999', amount: 100000, description: 'Lunch' }),
        responses: {
          200: reply('Transferred', { success: true, message: 'Transfer successful', data: { transferGroupId: 'TRF-1731-ab12cd34', amount: 100000, amountNaira: 1000, newBalance: 400000, newBalanceNaira: 4000 } }),
          400: reply('Insufficient balance, or missing Idempotency-Key', { success: false, message: 'Insufficient balance' }),
          409: reply('Key already used for a different transfer', { success: false, message: 'This Idempotency-Key was already used for a different transfer. Use a new key.' }),
          404: reply('Recipient has no wallet', { success: false, message: 'Recipient wallet not found' }),
        },
      },
    },
    '/api/wallet/withdraw': {
      post: {
        tags: ['Withdrawals'], summary: 'Request a withdrawal (manual payout for now)', security: asUser,
        parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', minLength: 8, maxLength: 64, example: 'a3f1c9d2-7b4e-4c1a-9e55-0d2f6b8a1c77' }, description: 'One unique value per user action (a UUID made when the form opens). Send the SAME value to retry the same request: the money moves once and you get the original result back. Use a NEW value for a new request.' }],
        description: 'Automated bank payout is **not integrated yet**. The amount is taken out of the wallet immediately and the response contains a `manualPayment` block telling operations exactly what to pay. Minimum ₦100.',
        requestBody: json(
          obj({ amount: int(500000, 'kobo (500000 = ₦5,000)'), bankName: str('GTBank'), accountNumber: str('0123456789', '10 digits'), accountName: str('Ada Obi'), narration: str('Rent') }, ['amount', 'bankName', 'accountNumber', 'accountName']),
          { amount: 500000, ...bank, narration: 'Rent' }
        ),
        responses: {
          202: reply('Accepted, awaiting manual payout', {
            success: true,
            message: 'Withdrawal request received. Automated payout is not enabled yet, so it will be paid out manually.',
            data: {
              withdrawal: { reference: 'WDR-1731-ab12cd34', status: 'pending_manual', ...money, bank },
              manualPayment: {
                required: true, status: 'pending_manual',
                instruction: 'Automated payout is not enabled yet. Operations must manually pay ₦5,000.00 to the account below, then mark this withdrawal as paid.',
                payTo: bank, amount: { kobo: 500000, naira: 5000, formatted: '₦5,000.00', currency: 'NGN' }, paymentReference: 'WDR-1731-ab12cd34',
              },
              wallet: { balance: 750000, balanceNaira: 7500, currency: 'NGN' },
            },
          }),
          400: reply('Insufficient balance or below minimum', { success: false, message: 'Insufficient balance' }),
        },
      },
    },
    '/api/wallet/withdrawals': {
      get: { tags: ['Withdrawals'], summary: 'My withdrawal requests', security: asUser, responses: { 200: reply('List', { success: true, data: { withdrawals: [], total: 0, page: 1, pages: 0 } }) } },
    },
    '/api/wallet/admin/withdrawals': {
      get: {
        tags: ['Admin'], summary: 'Withdrawals awaiting manual payout (admin)', security: asAdmin,
        parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['pending_manual', 'paid', 'rejected', 'all'], default: 'pending_manual' } }],
        responses: { 200: reply('List', { success: true, data: { withdrawals: [], total: 0 } }), 403: reply('Not an admin', { success: false, message: 'Admin only' }) },
      },
    },
    '/api/wallet/withdrawals/{reference}/complete': {
      patch: {
        tags: ['Admin'], summary: 'Mark a withdrawal as paid out (admin)', security: asAdmin,
        parameters: [{ name: 'reference', in: 'path', required: true, schema: { type: 'string' }, example: 'WDR-1731-ab12cd34' }],
        requestBody: json(obj({ payoutReference: str('GTB-TRF-889911'), note: str('Paid via bank app') }), { payoutReference: 'GTB-TRF-889911', note: 'Paid via bank app' }),
        responses: { 200: reply('Marked paid', { success: true, message: 'Withdrawal marked as paid' }), 404: reply('Not pending', { success: false, message: 'No pending withdrawal with that reference' }) },
      },
    },
    '/api/wallet/withdrawals/{reference}/reject': {
      patch: {
        tags: ['Admin'], summary: 'Reject a withdrawal and return the money (admin)', security: asAdmin,
        parameters: [{ name: 'reference', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: json(obj({ note: str('Account name mismatch') }), { note: 'Account name mismatch' }),
        responses: { 200: reply('Rejected, money returned', { success: true, message: 'Withdrawal rejected and the money returned to the wallet' }) },
      },
    },
    '/api/wallet/internal/debit': {
      post: {
        tags: ['Internal'], summary: 'Debit a wallet (called by the Payment Service)', security: [{ InternalSecret: [] }],
        requestBody: json(obj({ userId: str('665f...'), amount: int(250000), reference: str('PAY-1731-ab12cd34'), source: str('purchase'), description: str('Order 42') }, ['userId', 'amount', 'reference']), { userId: '665f1c2e9b1d8a0012345678', amount: 250000, reference: 'PAY-1731-ab12cd34', description: 'Order 42' }),
        responses: { 200: reply('Debited (or idempotent replay)', { success: true, data: { reference: 'PAY-1731-ab12cd34', amount: 250000, amountNaira: 2500, balance: 250000, balanceNaira: 2500, replay: false } }), 400: reply('Insufficient balance', { success: false, message: 'Insufficient balance' }) },
      },
    },
    '/api/wallet/internal/reverse': {
      post: {
        tags: ['Internal'], summary: 'Reverse an earlier debit (called by the Payment Service)', security: [{ InternalSecret: [] }],
        requestBody: json(obj({ originalReference: str('PAY-1731-ab12cd34'), description: str('Order cancelled') }, ['originalReference']), { originalReference: 'PAY-1731-ab12cd34' }),
        responses: { 200: reply('Reversed', { success: true, data: { balance: 500000, balanceNaira: 5000, replay: false } }) },
      },
    },
  },
};