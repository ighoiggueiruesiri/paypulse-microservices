// shared/money.js
// The system stores and moves money in KOBO (integers) so there are never
// floating-point rounding bugs. Humans think in NAIRA, so every API response
// shows both: `amount` (kobo, exact) and `amountNaira` (human friendly).

// 150000 kobo -> 1500   (a number with at most 2 decimal places)
function toNaira(kobo) {
  return Math.round(Number(kobo)) / 100;
}

// 150000 kobo -> "₦1,500.00"  (for emails and messages)
function formatNaira(kobo) {
  return '₦' + toNaira(kobo).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// 1500 naira -> 150000 kobo
function nairaToKobo(naira) {
  return Math.round(Number(naira) * 100);
}

// A self-describing money object: { kobo, naira, formatted, currency }
function money(kobo) {
  return { kobo, naira: toNaira(kobo), formatted: formatNaira(kobo), currency: 'NGN' };
}

// Copy an object (or Mongoose document) and add a "<field>Naira" next to each
// kobo field:  withNaira({ amount: 150000 }, ['amount'])
//          ->  { amount: 150000, amountNaira: 1500 }
function withNaira(obj, fields) {
  const plain = obj && typeof obj.toObject === 'function' ? obj.toObject() : { ...obj };
  for (const field of fields) {
    if (typeof plain[field] === 'number') {
      plain[`${field}Naira`] = toNaira(plain[field]);
    }
  }
  return plain;
}

module.exports = { toNaira, formatNaira, nairaToKobo, money, withNaira };
