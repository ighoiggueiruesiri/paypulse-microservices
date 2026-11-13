const mongoose = require('mongoose');

const paymentTransactionSchema = new mongoose.Schema({
  userId:           { type: String, required: true, index: true },
  reference:        { type: String, required: true, unique: true },
  gatewayReference: { type: String, default: null },
  provider:         { type: String, enum: ['paystack', 'monnify', 'wallet'], required: true },
  purpose:          { type: String, enum: ['wallet_funding', 'order_payment'], required: true },
  amount:           { type: Number, required: true }, // in kobo
  currency:         { type: String, default: 'NGN' },
  status:           { type: String, enum: ['pending', 'success', 'failed', 'abandoned', 'reversed'], default: 'pending' },
  channel:          { type: String, default: null }, // card, bank, ussd, etc.
  customerEmail:    { type: String, required: true },
  failureReason:    { type: String, default: null },
  needsReview:      { type: Boolean, default: false },
  gatewayResponse:  { type: mongoose.Schema.Types.Mixed, default: null },
  metadata:         { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

module.exports = mongoose.model('PaymentTransaction', paymentTransactionSchema);
