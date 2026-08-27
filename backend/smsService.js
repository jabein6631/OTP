const twilio = require("twilio");

const sendOTPSms = async (toPhone, otp) => {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_PHONE_NUMBER;

  if (!sid || !token || !fromNumber) {
    throw new Error("Missing Twilio credentials in environment variables.");
  }

  const client = twilio(sid, token);

  return await client.messages.create({
    body: `Your OTP verification code is: ${otp}\nValid for 10 minutes. Do not share it with anyone.`,
    from: fromNumber,
    to: toPhone, // e.g. +919110559296
  });
};

module.exports = sendOTPSms;
