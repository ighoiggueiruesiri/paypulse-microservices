// shared/requestLogger.js
// Logs one line per request, including the x-request-id the API Gateway attached.
// Searching your terminals for that id shows one request's whole journey.
module.exports = function requestLogger(serviceName) {
  return (req, res, next) => {
    const id = req.headers['x-request-id'] || '-';
    const start = Date.now();
    res.on('finish', () => {
      console.log(`[${serviceName}] ${id} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`);
    });
    next();
  };
};
