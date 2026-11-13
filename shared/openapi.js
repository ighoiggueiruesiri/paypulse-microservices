// shared/openapi.js
// Small helpers so each service can describe its API (OpenAPI 3) without repeating boilerplate.
// Each service serves its spec at /openapi.json and a Swagger UI page at /docs.
// The gateway reads every service's /openapi.json and merges them into ONE page.

// When you call a service DIRECTLY (port 400x) there is no gateway to log you in,
// so Swagger lets you type the identity headers yourself via the "Authorize" button.
const headerSecuritySchemes = {
  UserIdHeader:    { type: 'apiKey', in: 'header', name: 'x-user-id',    description: 'Any user id, e.g. 665f1c2e9b1d8a0012345678 (direct service testing only)' },
  UserEmailHeader: { type: 'apiKey', in: 'header', name: 'x-user-email', description: 'The user email (direct service testing only)' },
  UserRoleHeader:  { type: 'apiKey', in: 'header', name: 'x-user-role',  description: '"user" or "admin" (direct service testing only)' },
};

const asUser = [{ UserIdHeader: [], UserEmailHeader: [] }];
const asAdmin = [{ UserIdHeader: [], UserRoleHeader: [] }];
const publicRoute = []; // no login needed

const json = (schema, example) => ({
  required: true,
  content: { 'application/json': { schema, example } },
});

const reply = (description, example) => ({
  description,
  content: { 'application/json': { example } },
});

const obj = (properties, required) => ({ type: 'object', properties, required });
const str = (example, description) => ({ type: 'string', example, description });
const int = (example, description) => ({ type: 'integer', example, description });

const standardErrors = {
  400: reply('Bad request / validation failed', { success: false, message: 'Validation failed' }),
  401: reply('Missing or invalid identity', { success: false, message: 'Missing user identity' }),
};

module.exports = {
  headerSecuritySchemes, asUser, asAdmin, publicRoute, json, reply, obj, str, int, standardErrors,
};
