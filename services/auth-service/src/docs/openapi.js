const { json, reply, obj, str, publicRoute, standardErrors } = require('../../../../shared/openapi');

const tokens = {
  accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  refreshToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
};

module.exports = {
  openapi: '3.0.3',
  info: { title: 'PayPulse Auth Service', version: '1.0.0', description: 'Sign up, log in, verify email, refresh tokens.' },
  servers: [{ url: 'http://localhost:4001' }],
  tags: [{ name: 'Auth' }],
  paths: {
    '/api/auth/register': {
      post: {
        tags: ['Auth'], summary: 'Create an account', security: publicRoute,
        description: 'Creates the user, emails a 6-digit OTP (via Kafka -> Notification Service) and returns tokens.',
        requestBody: json(
          obj({ firstName: str('Ada'), lastName: str('Obi'), email: str('ada@example.com'), phone: str('08012345678'), password: str('Secret123!', 'min 8 characters') }, ['firstName', 'lastName', 'email', 'password']),
          { firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08012345678', password: 'Secret123!' }
        ),
        responses: {
          201: reply('Account created', { success: true, data: { user: { id: '665f1c2e9b1d8a0012345678', email: 'ada@example.com', firstName: 'Ada' }, tokens } }),
          400: standardErrors[400],
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'], summary: 'Log in and get tokens', security: publicRoute,
        description: 'Copy `data.tokens.accessToken`, press **Authorize** at the top of this page and paste it to call protected endpoints.',
        requestBody: json(obj({ email: str('ada@example.com'), password: str('Secret123!') }, ['email', 'password']), { email: 'ada@example.com', password: 'Secret123!' }),
        responses: {
          200: reply('Logged in', { success: true, data: { user: { id: '665f1c2e9b1d8a0012345678', email: 'ada@example.com', firstName: 'Ada', role: 'user' }, tokens } }),
          401: reply('Wrong email or password', { success: false, message: 'Invalid email or password' }),
        },
      },
    },
    '/api/auth/verify-otp': {
      post: {
        tags: ['Auth'], summary: 'Verify email with the 6-digit code', security: publicRoute,
        requestBody: json(obj({ email: str('ada@example.com'), otp: str('123456') }, ['email', 'otp']), { email: 'ada@example.com', otp: '123456' }),
        responses: {
          200: reply('Verified', { success: true, data: { message: 'Email verified successfully' } }),
          400: reply('Wrong or expired code', { success: false, message: 'Invalid OTP' }),
        },
      },
    },
    '/api/auth/resend-otp': {
      post: {
        tags: ['Auth'], summary: 'Get a new verification code (the old one expires after 10 minutes)', security: publicRoute,
        description: 'Always answers 200 with the same message, whether or not the email is registered, so it cannot be used to find out who has an account.',
        requestBody: json(obj({ email: str('ada@example.com') }, ['email']), { email: 'ada@example.com' }),
        responses: {
          200: reply('Done', { success: true, data: { message: 'If that account exists and is not verified yet, a new code has been sent' } }),
          400: standardErrors[400],
        },
      },
    },
    '/api/auth/refresh-token': {
      post: {
        tags: ['Auth'], summary: 'Swap a refresh token for new tokens', security: publicRoute,
        requestBody: json(obj({ refreshToken: str('eyJhbGciOi...') }, ['refreshToken']), { refreshToken: tokens.refreshToken }),
        responses: {
          200: reply('New tokens', { success: true, data: tokens }),
          401: reply('Invalid refresh token', { success: false, message: 'Invalid or expired refresh token' }),
        },
      },
    },
  },
};