const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  userId:    { type: String, required: true, index: true },
  channel:   { type: String, enum: ['email', 'sms', 'push'], default: 'email' },
  subject:   { type: String, default: '' },
  body:      { type: String, required: true },
  status:    { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending' },
  dedupeKey: { type: String, unique: true, sparse: true },
  // dedupeKey prevents the same notification from being sent twice.
  // Example: "wallet.credited-PAY-ref123" — if this key already exists,
  // the notification is skipped (idempotent).
  errorMessage: { type: String },
  sentAt:    { type: Date },
}, { timestamps: true });

module.exports = mongoose.model('Notification', notificationSchema);
