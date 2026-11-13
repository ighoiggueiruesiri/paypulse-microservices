const crypto = require('crypto');

// Request correlation: every request gets an id that travels to every service
// (header x-request-id), appears in every log line, and is returned to the client.
// If something breaks, search all terminals for that id to see the whole journey.
function requestId(req, res, next) {
  const incoming = req.headers['x-request-id'];
  // Accept a caller's id only if it looks harmless (stops log injection)
  const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  req.id = id;
  req.headers['x-request-id'] = id;
  res.setHeader('x-request-id', id);
  next();
}

function accessLog(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`[gateway] ${req.id} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`);
  });
  next();
}

module.exports = { requestId, accessLog };
