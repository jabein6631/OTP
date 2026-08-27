const https = require("https");
const nodemailer = require("nodemailer");

// 1. Brevo HTTP API sender (using modern native fetch)
const sendViaBrevo = async (toEmail, otp) => {
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": process.env.BREVO_API_KEY,
      "Accept": "application/json",
    },
    body: JSON.stringify({
      sender: {
        name: process.env.SENDER_NAME || "SK Jabein OTP Auth",
        email: process.env.SENDER_EMAIL || "shaikmahi6631@gmail.com",
      },
      to: [{ email: toEmail }],
      subject: "Your OTP Verification Code",
      htmlContent: `
        <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #6366f1; margin-bottom: 8px;">OTP Verification</h2>
          <p style="color: #64748b;">Use the code below to complete your login. It expires in <strong>10 minutes</strong>.</p>
          <div style="font-size: 2.5rem; font-weight: 700; letter-spacing: 0.5rem; color: #1e293b; background: #f1f5f9; padding: 20px; border-radius: 8px; text-align: center; margin: 24px 0;">
            ${otp}
          </div>
          <p style="color: #94a3b8; font-size: 0.85rem;">If you didn't request this, you can safely ignore this email.</p>
        </div>
      `,
    }),
    signal: AbortSignal.timeout(8000),
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Brevo API error ${response.status}: ${JSON.stringify(result)}`);
  }
  return result;
};

// 2. Nodemailer (Direct Gmail SMTP)
const sendViaNodemailer = async (toEmail, otp) => {
  const user = process.env.EMAIL_USER || process.env.GMAIL_USER;
  const pass = process.env.EMAIL_PASS || process.env.GMAIL_APP_PASS;

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
  });

  return transporter.sendMail({
    from: `"${process.env.SENDER_NAME || 'OTP Verification'}" <${user}>`,
    to: toEmail,
    subject: "Your OTP Verification Code",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #6366f1; margin-bottom: 8px;">OTP Verification</h2>
        <p style="color: #64748b;">Use the code below to complete your login. It expires in <strong>10 minutes</strong>.</p>
        <div style="font-size: 2.5rem; font-weight: 700; letter-spacing: 0.5rem; color: #1e293b; background: #f1f5f9; padding: 20px; border-radius: 8px; text-align: center; margin: 24px 0;">
          ${otp}
        </div>
        <p style="color: #94a3b8; font-size: 0.85rem;">Valid for 10 minutes. If you didn't request this, ignore this email.</p>
      </div>
    `,
  });
};

const sendOTPEmail = async (toEmail, otp) => {
  if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
    return sendViaNodemailer(toEmail, otp);
  } else if (process.env.BREVO_API_KEY) {
    return sendViaBrevo(toEmail, otp);
  }
  throw new Error("No email credentials configured. Please set EMAIL_USER + EMAIL_PASS or BREVO_API_KEY in .env");
};

module.exports = sendOTPEmail;
