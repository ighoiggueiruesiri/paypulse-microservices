const nodemailer = require('nodemailer');
const env = require('../config/env');

let transporters = null; // list of transporters to try, in order
let smtpDownUntil = 0;   // after a total failure, skip SMTP for a while so emails don't each wait ~16s

// Turn the HTML body into readable text for the terminal
function toText(html) {
  return String(html).replace(/<\/(p|h\d|div|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{2,}/g, '\n').trim();
}

// In development there is no real mail server, so we use Ethereal: a fake inbox that
// catches emails (nothing is delivered). Some networks block its SMTP port 587, so we
// try 587 first and then 465. If neither works, sendEmail() prints the email in the terminal.
async function getTransporters() {
  if (transporters) return transporters;

  const timeouts = { connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000 };

  // Production / your own SMTP server
  if (env.SMTP_USER && env.SMTP_PASS) {
    transporters = [nodemailer.createTransport({
      host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }, ...timeouts,
    })];
    return transporters;
  }

  console.log('[Email Client] No SMTP credentials set: creating an Ethereal test inbox...');
  const account = await nodemailer.createTestAccount();
  console.log(`[Email Client] Ethereal inbox: ${account.user}  (view mail at https://ethereal.email/login)`);
  const auth = { user: account.user, pass: account.pass };
  transporters = [
    nodemailer.createTransport({ host: 'smtp.ethereal.email', port: 587, secure: false, auth, ...timeouts }),
    nodemailer.createTransport({ host: 'smtp.ethereal.email', port: 465, secure: true, auth, ...timeouts }),
  ];
  return transporters;
}

async function sendEmail({ to, subject, body }) {
  const developmentMode = !(env.SMTP_USER && env.SMTP_PASS);
  let lastError;

  try {
    if (developmentMode && Date.now() < smtpDownUntil) throw new Error('SMTP skipped (recent failure)');
    for (const mailer of await getTransporters()) {
      try {
        const info = await mailer.sendMail({ from: env.EMAIL_FROM, to, subject, html: body });
        const preview = nodemailer.getTestMessageUrl(info);
        if (preview) console.log(`[Email Client] Preview URL: ${preview}`);
        return info;
      } catch (err) {
        lastError = err;
        console.error(`[Email Client] SMTP attempt failed: ${err.message}`);
      }
    }
  } catch (err) {
    lastError = err; // could not even create the Ethereal inbox (no internet?)
    transporters = null; // try again next time
    console.error(`[Email Client] ${err.message}`);
  }

  if (developmentMode) {
    if (Date.now() >= smtpDownUntil) smtpDownUntil = Date.now() + 5 * 60 * 1000;
    // Dev fallback: show the email right here so you can still read OTPs and amounts.
    console.log('\n[Email Client] Could not reach any mail server, so here is the email instead:');
    console.log('------------------------------------------------------------');
    console.log(`To:      ${to}\nSubject: ${subject}\n\n${toText(body)}`);
    console.log('------------------------------------------------------------\n');
    return { printedToConsole: true };
  }
  throw lastError;
}

module.exports = { sendEmail };