const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/user.model');
const { publishEvent } = require('../../../../shared/eventBus');
const { TOPICS } = require('../../../../shared/topics');
const env = require('../config/env');

function generateTokens(user) {
  const payload = { id: user._id, email: user.email, role: user.role };
  const accessToken = jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
  const refreshToken = jwt.sign(payload, env.REFRESH_SECRET, { expiresIn: env.REFRESH_EXPIRES_IN });
  return { accessToken, refreshToken };
}

async function register({ firstName, lastName, email, phone, password }) {
  const existing = await User.findOne({ email });
  if (existing) throw new Error('Email already registered');

  const user = await User.create({ firstName, lastName, email, phone, password });

  // Generate OTP for email verification
  const otp = crypto.randomInt(100000, 999999).toString();
  user.otp = otp;
  user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
  await user.save();

  // Publish events to Kafka
  await publishEvent(TOPICS.AUTH, 'user.registered', {
    userId: user._id.toString(),
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
  });

  await publishEvent(TOPICS.AUTH, 'otp.requested', {
    userId: user._id.toString(),
    email: user.email,
    firstName: user.firstName,
    otp,
    purpose: 'email_verification',
  });

  const tokens = generateTokens(user);
  return {
    user: { id: user._id, email: user.email, firstName: user.firstName },
    tokens,
  };
}

async function login({ email, password }) {
  const user = await User.findOne({ email });
  if (!user) throw new Error('Invalid email or password');

  const isMatch = await user.comparePassword(password);
  if (!isMatch) throw new Error('Invalid email or password');

  const tokens = generateTokens(user);
  return {
    user: { id: user._id, email: user.email, firstName: user.firstName, role: user.role },
    tokens,
  };
}

async function verifyOtp({ email, otp }) {
  const user = await User.findOne({ email });
  if (!user) throw new Error('User not found');
  if (user.otp !== otp) throw new Error('Invalid OTP');
  if (user.otpExpiresAt < new Date()) throw new Error('OTP has expired');

  user.isVerified = true;
  user.otp = null;
  user.otpExpiresAt = null;
  await user.save();

  return { message: 'Email verified successfully' };
}

// Send a fresh code (the old one lasts 10 minutes). The reply is the same whether or not the
// account exists, so this endpoint can't be used to discover which emails are registered.
async function resendOtp({ email }) {
  const user = await User.findOne({ email });
  if (user && !user.isVerified) {
    const otp = crypto.randomInt(100000, 999999).toString();
    user.otp = otp;
    user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    await publishEvent(TOPICS.AUTH, 'otp.requested', {
      userId: user._id.toString(),
      email: user.email,
      firstName: user.firstName,
      otp,
      purpose: 'email_verification',
    });
  }
  return { message: 'If that account exists and is not verified yet, a new code has been sent' };
}

async function refreshToken(token) {
  try {
    const decoded = jwt.verify(token, env.REFRESH_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) throw new Error('User not found');
    const tokens = generateTokens(user);
    return tokens;
  } catch (err) {
    throw new Error('Invalid or expired refresh token');
  }
}

module.exports = { register, login, verifyOtp, resendOtp, refreshToken };