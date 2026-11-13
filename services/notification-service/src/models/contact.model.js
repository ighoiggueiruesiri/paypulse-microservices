const mongoose = require('mongoose');

// Contact is a "read model": a local copy of the user details this service needs.
// It never calls the Auth Service. It learns about users from Kafka (user.registered).
const contactSchema = new mongoose.Schema({
  userId:    { type: String, required: true, unique: true },
  email:     { type: String, required: true },
  firstName: { type: String, default: '' },
  lastName:  { type: String, default: '' },
  phone:     { type: String, default: '' },
}, { timestamps: true });

module.exports = mongoose.model('Contact', contactSchema);
