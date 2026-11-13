// Validates req.body against a Joi schema.
// On success it REPLACES req.body with the cleaned value, so defaults
// (like provider = "paystack") are applied and unknown fields are dropped.
function validate(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: error.details.map((d) => d.message),
      });
    }
    req.body = value;
    next();
  };
}

module.exports = { validate };
