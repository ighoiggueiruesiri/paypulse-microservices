const express = require('express');
const walletService = require('../services/wallet.service');
const withdrawalService = require('../services/withdrawal.service');
const { requireUser, requireAdmin, internalOnly, requireIdempotencyKey, validate, Joi } = require('../middleware/guards');
const { withNaira } = require('../../../../shared/money');

const router = express.Router();

// Turn any error into a JSON response with the right status code.
function fail(res, err) {
  const status = err.status || 500;
  if (status === 500) console.error('[Wallet] Unexpected error:', err);
  res.status(status).json({ success: false, message: status === 500 ? 'Internal error' : err.message });
}

const kobo = Joi.number().integer().min(1).required();

const transferSchema = Joi.object({
  toUserId: Joi.string().required(),
  amount: kobo,
  description: Joi.string().max(200).allow(''),
});

const withdrawSchema = Joi.object({
  amount: kobo,
  bankName: Joi.string().min(2).max(100).required(),
  accountNumber: Joi.string().pattern(/^\d{10}$/).required().messages({
    'string.pattern.base': 'accountNumber must be a 10-digit NUBAN',
  }),
  accountName: Joi.string().min(2).max(100).required(),
  narration: Joi.string().max(140).allow(''),
});

const internalDebitSchema = Joi.object({
  userId: Joi.string().required(),
  amount: kobo,
  reference: Joi.string().required(),
  source: Joi.string().valid('purchase').default('purchase'),
  description: Joi.string().max(200).allow(''),
});

const internalReverseSchema = Joi.object({
  originalReference: Joi.string().required(),
  description: Joi.string().max(200).allow(''),
}).unknown(true);

const processSchema = Joi.object({
  payoutReference: Joi.string().max(100).allow('', null),
  note: Joi.string().max(300).allow('', null),
});

// ─────────── User routes (gateway supplies x-user-id) ───────────

router.get('/balance', requireUser, async (req, res) => {
  try {
    res.json({ success: true, data: await walletService.getBalance(req.headers['x-user-id']) });
  } catch (err) { fail(res, err); }
});

router.get('/history', requireUser, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    res.json({ success: true, data: await walletService.getHistory(req.headers['x-user-id'], page, limit) });
  } catch (err) { fail(res, err); }
});

router.post('/transfer', requireUser, requireIdempotencyKey, validate(transferSchema), async (req, res) => {
  try {
    const { toUserId, amount, description } = req.body;
    const result = await walletService.transfer({
      fromUserId: req.headers['x-user-id'], toUserId, amount, description, idempotencyKey: req.idempotencyKey,
    });
    res.json({
      success: true,
      message: result.replay ? 'Transfer already processed (duplicate request ignored)' : 'Transfer successful',
      data: withNaira(
        { transferGroupId: result.transferGroupId, amount, newBalance: result.senderBalance, replay: result.replay },
        ['amount', 'newBalance']
      ),
    });
  } catch (err) { fail(res, err); }
});

// Withdrawal: manual payout for now (see withdrawal.service.js)
router.post('/withdraw', requireUser, requireIdempotencyKey, validate(withdrawSchema), async (req, res) => {
  try {
    const { amount, bankName, accountNumber, accountName, narration } = req.body;
    const data = await withdrawalService.requestWithdrawal({
      userId: req.headers['x-user-id'],
      amount,
      bank: { bankName, accountNumber, accountName },
      narration,
      idempotencyKey: req.idempotencyKey,
    });
    res.status(202).json({
      success: true,
      message: 'Withdrawal request received. Automated payout is not enabled yet, so it will be paid out manually.',
      data,
    });
  } catch (err) { fail(res, err); }
});

router.get('/withdrawals', requireUser, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    res.json({ success: true, data: await withdrawalService.listMyWithdrawals(req.headers['x-user-id'], page, limit) });
  } catch (err) { fail(res, err); }
});

// ─────────── Admin routes (role must be "admin") ───────────

router.get('/admin/withdrawals', requireUser, requireAdmin, async (req, res) => {
  try {
    const status = ['pending_manual', 'paid', 'rejected', 'all'].includes(req.query.status) ? req.query.status : 'pending_manual';
    res.json({ success: true, data: await withdrawalService.listForAdmin(status, parseInt(req.query.page) || 1) });
  } catch (err) { fail(res, err); }
});

router.patch('/withdrawals/:reference/complete', requireUser, requireAdmin, validate(processSchema), async (req, res) => {
  try {
    const data = await withdrawalService.markPaid({
      reference: req.params.reference, adminId: req.headers['x-user-id'], ...req.body,
    });
    res.json({ success: true, message: 'Withdrawal marked as paid', data });
  } catch (err) { fail(res, err); }
});

router.patch('/withdrawals/:reference/reject', requireUser, requireAdmin, validate(processSchema), async (req, res) => {
  try {
    const data = await withdrawalService.reject({
      reference: req.params.reference, adminId: req.headers['x-user-id'], note: req.body.note,
    });
    res.json({ success: true, message: 'Withdrawal rejected and the money returned to the wallet', data });
  } catch (err) { fail(res, err); }
});

// ─────────── Internal routes (service-to-service, never exposed by the gateway) ───────────

router.post('/internal/debit', internalOnly, validate(internalDebitSchema), async (req, res) => {
  try {
    const { userId, amount, reference, source, description } = req.body;
    const result = await walletService.debit({ userId, amount, source, reference, description });
    res.json({
      success: true,
      message: result.replay ? 'Already processed (idempotent replay)' : 'Debit successful',
      data: withNaira({ reference, amount, balance: result.balance, replay: result.replay }, ['amount', 'balance']),
    });
  } catch (err) { fail(res, err); }
});

router.post('/internal/reverse', internalOnly, validate(internalReverseSchema), async (req, res) => {
  try {
    const result = await walletService.reverseDebit(req.body);
    res.json({
      success: true,
      message: result.replay ? 'Already reversed (idempotent replay)' : 'Reversal successful',
      data: withNaira({ balance: result.balance, replay: result.replay }, ['balance']),
    });
  } catch (err) { fail(res, err); }
});

module.exports = router;