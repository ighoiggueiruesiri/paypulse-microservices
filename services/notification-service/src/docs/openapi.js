const { headerSecuritySchemes, asUser, reply, standardErrors } = require('../../../../shared/openapi');

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'PayPulse Notification Service',
    version: '1.0.0',
    description: 'Mostly event-driven: it listens to Kafka and sends emails. This small HTTP API lets you see what was sent.',
  },
  servers: [{ url: 'http://localhost:4004' }],
  tags: [{ name: 'Notifications' }],
  components: { securitySchemes: headerSecuritySchemes },
  paths: {
    '/api/notifications': {
      get: {
        tags: ['Notifications'], summary: 'My notifications (newest first)', security: asUser,
        parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } }],
        responses: {
          200: reply('List', { success: true, data: { notifications: [{ channel: 'email', subject: 'Payment Received - ₦5,000.00', status: 'sent', sentAt: '2026-11-13T02:10:00.000Z' }], total: 1, page: 1, pages: 1 } }),
          401: standardErrors[401],
        },
      },
    },
  },
};
