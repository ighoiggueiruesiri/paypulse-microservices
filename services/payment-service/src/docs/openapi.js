const { headerSecuritySchemes, asUser, publicRoute, json, reply, obj, str, int, standardErrors } = require('../../../../shared/openapi');

const txn = {
  reference: 'PAY-1731-ab12cd34', provider: 'paystack', purpose: 'wallet_funding', status: 'success',
  amount: 500000, amountNaira: 5000, currency: 'NGN', channel: 'card',
};

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'PayPulse Payment Service',
    version: '1.0.0',
    description: 'Collects money through Paystack. Amounts are in **kobo** (100 kobo = ₦1); every response also shows the naira value in `...Naira`.\n\n**Try it:** 1) `POST /initialize`  2) open `authorizationUrl` and pay with a Paystack test card  3) you are redirected to `/callback`, which verifies the payment and the wallet is funded.',
  },
  servers: [{ url: 'http://localhost:4002' }],
  tags: [{ name: 'Payments' }, { name: 'Paystack' }],
  components: { securitySchemes: headerSecuritySchemes },
  paths: {
    '/api/payments/initialize': {
      post: {
        tags: ['Payments'], summary: 'Start a Paystack checkout', security: asUser,
        requestBody: json(
          obj({ amount: int(500000, 'kobo. 500000 = ₦5,000. Minimum 10000 (₦100)'), purpose: { type: 'string', enum: ['wallet_funding', 'order_payment'], example: 'wallet_funding' }, email: str('ada@example.com', 'optional, defaults to your account email'), metadata: { type: 'object' } }, ['amount', 'purpose']),
          { amount: 500000, purpose: 'wallet_funding' }
        ),
        responses: {
          201: reply('Checkout created. Open authorizationUrl in a browser.', { success: true, data: { reference: 'PAY-1731-ab12cd34', amount: 500000, amountNaira: 5000, authorizationUrl: 'https://checkout.paystack.com/abc123', accessCode: 'abc123' } }),
          400: standardErrors[400],
        },
      },
    },
    '/api/payments/verify/{reference}': {
      get: {
        tags: ['Payments'], summary: 'Ask Paystack if a payment succeeded (safe to call repeatedly)', security: asUser,
        parameters: [{ name: 'reference', in: 'path', required: true, schema: { type: 'string' }, example: 'PAY-1731-ab12cd34' }],
        responses: {
          200: reply('Result. status is success | failed | pending', { success: true, data: { status: 'success', message: 'Payment verified', transaction: txn } }),
          400: reply('Unknown reference', { success: false, message: 'Transaction not found' }),
        },
      },
    },
    '/api/payments/callback': {
      get: {
        tags: ['Paystack'], summary: 'Where Paystack sends the customer after paying', security: publicRoute,
        description: 'Paystack redirects the browser here with `?reference=...`. It verifies the payment with Paystack, so the wallet gets funded even if the webhook is not set up.',
        parameters: [{ name: 'reference', in: 'query', schema: { type: 'string' } }, { name: 'trxref', in: 'query', schema: { type: 'string' } }],
        responses: { 200: reply('Result (HTML in a browser, JSON otherwise)', { success: true, data: { status: 'success', message: 'Payment verified', transaction: txn } }) },
      },
    },
    '/api/payments/webhook/paystack': {
      post: {
        tags: ['Paystack'], summary: 'Paystack calls this when a payment completes', security: publicRoute,
        description: 'Called by Paystack, not by you. Protected by the `x-paystack-signature` header (HMAC-SHA512 of the raw body using your secret key). Use it in Swagger only if you can compute that signature.',
        parameters: [{ name: 'x-paystack-signature', in: 'header', required: true, schema: { type: 'string' } }],
        requestBody: json({ type: 'object' }, { event: 'charge.success', data: { reference: 'PAY-1731-ab12cd34', amount: 500000 } }),
        responses: { 200: { description: 'Always 200 once the signature is valid' }, 401: reply('Bad signature', { message: 'Invalid signature' }) },
      },
    },
    '/api/payments/wallet-pay': {
      post: {
        tags: ['Payments'], summary: 'Pay for something from the wallet balance', security: asUser,
        description: 'Calls the Wallet Service over HTTP and waits for the answer (we need to know immediately if there is enough money).',
        requestBody: json(obj({ amount: int(250000, 'kobo (250000 = ₦2,500)'), relatedEntity: str('order-42') }, ['amount', 'relatedEntity']), { amount: 250000, relatedEntity: 'order-42' }),
        responses: {
          200: reply('Paid', { success: true, data: { status: 'success', transaction: { ...txn, provider: 'wallet', purpose: 'order_payment', amount: 250000, amountNaira: 2500 } } }),
          400: reply('Not enough balance', { success: false, message: 'Insufficient balance' }),
        },
      },
    },
    '/api/payments/my-transactions': {
      get: {
        tags: ['Payments'], summary: 'My payment history', security: asUser,
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } }],
        responses: { 200: reply('List', { success: true, data: { transactions: [txn], total: 1, page: 1, pages: 1 } }) },
      },
    },
  },
};
