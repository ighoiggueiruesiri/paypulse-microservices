const mongoose = require('mongoose');

// A withdrawal request. Automated payout (bank transfer API) is NOT integrated yet,
// so every request starts as "pending_manual": the money is already taken out of the
// user's wallet (held), and an operator pays it out by hand, then marks it paid.
const withdrawalSchema = new mongoose.Schema({
  userId:    { type: String, required: true, index: true },
  reference: { type: String, required: true, unique: true },
  amount:    { type: Number, required: true }, // kobo
  currency:  { type: String, default: 'NGN' },
  status:    { type: String, enum: ['pending_manual', 'paid', 'rejected'], default: 'pending_manual', index: true },
  bank: {
    bankName:      { type: String, required: true },
    accountNumber: { type: String, required: true },
    accountName:   { type: String, required: true },
  },
  narration:       { type: String, default: '' },
  processedBy:     { type: String, default: null }, // admin user id
  processedAt:     { type: Date, default: null },
  payoutReference: { type: String, default: null }, // bank transfer ref the operator used
  note:            { type: String, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Withdrawal', withdrawalSchema);
