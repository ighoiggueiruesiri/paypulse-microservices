const mongoose = require('mongoose');

const walletSchema = new mongoose.Schema({
  userId:   { type: String, required: true, unique: true, index: true },
  balance:  { type: Number, default: 0 }, // in kobo
  currency: { type: String, default: 'NGN' },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

module.exports = mongoose.model('Wallet', walletSchema);
