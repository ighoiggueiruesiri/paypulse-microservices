const nodemailer = require('nodemailer');
const env = require('../config/env');

let transporter = null;

async function getTransporter() {
  if (transporter) return transporter;

  // If no SMTP credentials are set, create an Ethereal test account automatically.
  // Ethereal is a fake SMTP service — emails are captured but never actually delivered.
  // Perfect for development and testing. Visit https://ethereal.email to see them.
  if (!env.SMTP_USER || !env.SMTP_PASS) {
    console.log('[Email Client] No SMTP credentials found, creating Ethereal test account...');
    const testAccount = await nodemailer.createTestAccount();
    transporter = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });
    console.log(`[Email Client] Ethereal account created: ${testAccount.user}`);
    console.log(`[Email Client] View sent emails at: https://ethereal.email/login`);
    return transporter;
  }

  // Production: use the configured SMTP server
  transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
  });

  return transporter;
}

async function sendEmail({ to, subject, body }) {
  const mailer = await getTransporter();
  const info = await mailer.sendMail({
    from: env.EMAIL_FROM,
    to,
    subject,
    html: body,
  });

  // In dev with Ethereal, log the preview URL so you can see the email
  const previewUrl = nodemailer.getTestMessageUrl(info);
  if (previewUrl) {
    console.log(`[Email Client] Preview URL: ${previewUrl}`);
  }

  return info;
}

module.exports = { sendEmail };
