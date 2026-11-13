const mongoose = require('mongoose');

const ledgerEntrySchema = new mongoose.Schema({
  walletId:        { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet', required: true, index: true },
  userId:          { type: String, required: true, index: true },
  type:            { type: String, enum: ['credit', 'debit'], required: true },
  amount:          { type: Number, required: true }, // in kobo, always positive
  balanceBefore:   { type: Number, required: true },
  balanceAfter:    { type: Number, required: true },
  currency:        { type: String, default: 'NGN' },
  reference:       { type: String, required: true, unique: true },
  transferGroupId: { type: String, default: null },
  source:          { type: String, enum: ['funding', 'purchase', 'refund', 'transfer', 'reversal', 'withdrawal'], required: true },
  description:     { type: String, default: '' },
  metadata:        { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

module.exports = mongoose.model('LedgerEntry', ledgerEntrySchema);
