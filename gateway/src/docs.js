const env = require('./config/env');

// ONE Swagger page for the whole platform.
// The gateway asks each service for its /openapi.json and merges them, so the docs
// can never drift away from the services. A service that is down is simply left out.
let cache = { at: 0, spec: null };

async function fetchSpec(service) {
  for (const target of service.targets) {
    try {
      const res = await fetch(`${target}/openapi.json`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return await res.json();
    } catch { /* try the next instance */ }
  }
  return null;
}

async function buildSpec() {
  const merged = {
    openapi: '3.0.3',
    info: {
      title: 'PayPulse API (via API Gateway)',
      version: '1.0.0',
      description: '1. `POST /api/auth/login`\n2. Copy `data.tokens.accessToken`\n3. Press **Authorize** and paste it\n4. Call any endpoint.\n\nAmounts are in **kobo**; every response also includes the naira value.',
    },
    servers: [{ url: '/' }],
    tags: [],
    paths: {
      '/health': {
        get: {
          tags: ['Gateway'], summary: 'Health of the gateway and every service', security: [],
          responses: { 200: { description: 'All services up' }, 503: { description: 'At least one service is down' } },
        },
      },
    },
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
    security: [{ bearerAuth: [] }],
  };
  merged.tags.push({ name: 'Gateway' });

  const specs = await Promise.all(Object.values(env.services).map(fetchSpec));
  for (const spec of specs.filter(Boolean)) {
    for (const t of spec.tags || []) {
      if (t.name !== 'Internal') merged.tags.push(t);
    }
    for (const [path, item] of Object.entries(spec.paths)) {
      if (path.includes('/internal/')) continue;              // the gateway blocks these
      const copy = JSON.parse(JSON.stringify(item));
      for (const op of Object.values(copy)) {
        // keep "public" routes public; everything else uses the gateway's bearer token
        op.security = Array.isArray(op.security) && op.security.length === 0 ? [] : [{ bearerAuth: [] }];
      }
      merged.paths[path] = copy;
    }
  }
  return merged;
}

async function openApiHandler(req, res) {
  if (!cache.spec || Date.now() - cache.at > 15000) {
    cache = { at: Date.now(), spec: await buildSpec() };
  }
  res.json(cache.spec);
}

module.exports = { openApiHandler };
