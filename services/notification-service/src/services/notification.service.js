const Notification = require('../models/notification.model');
const Contact = require('../models/contact.model');
const { sendEmail } = require('../utils/emailClient');

async function upsertContact({ userId, email, firstName, lastName, phone }) {
  const fields = { email };
  if (firstName !== undefined) fields.firstName = firstName;
  if (lastName !== undefined) fields.lastName = lastName;
  if (phone !== undefined && phone !== null) fields.phone = phone;
  return Contact.findOneAndUpdate({ userId }, { $set: fields }, { upsert: true, new: true });
}

async function getContact(userId) {
  return Contact.findOne({ userId });
}

// Create + send one notification. `dedupeKey` makes it idempotent: the same event
// delivered twice produces ONE email.
async function notify({ userId, channel = 'email', subject, body, dedupeKey }) {
  let notification;
  try {
    notification = await Notification.create({ userId, channel, subject, body, dedupeKey, status: 'pending' });
  } catch (err) {
    if (err.code === 11000) {
      console.log(`[Notification] Duplicate skipped: ${dedupeKey}`);
      return null;
    }
    throw err;
  }

  try {
    if (channel === 'email') {
      const contact = await getContact(userId);
      if (!contact) throw new Error(`No contact stored for user ${userId}`);
      await sendEmail({ to: contact.email, subject, body });
    }
    notification.status = 'sent';
    notification.sentAt = new Date();
    await notification.save();
    console.log(`[Notification] Sent ${channel} to ${userId}: ${subject}`);
  } catch (err) {
    notification.status = 'failed';
    notification.errorMessage = err.message;
    await notification.save();
    console.error(`[Notification] Failed for ${userId}: ${err.message}`);
  }
  return notification;
}

async function listForUser(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Notification.find({ userId }).select('-body').sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments({ userId }),
  ]);
  return { notifications: items, total, page, pages: Math.ceil(total / limit) };
}

module.exports = { upsertContact, getContact, notify, listForUser };
