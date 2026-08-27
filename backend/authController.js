const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const OTP = require("./OTP");
const User = require("./User");
const sendOTPEmail = require("./emailService");
const sendOTPSms = require("./smsService");

// In-memory store fallback when MongoDB is not connected
const memoryOTPStore = new Map();
const memoryUserStore = new Map();

// Generate a 6-digit OTP
const generateOTP = () => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

// Helper: Check if MongoDB is connected
const isMongoConnected = () => mongoose.connection && mongoose.connection.readyState === 1;

// ──────────────────────────────────────────────
//  POST /api/auth/send-otp
//  Body: { email } OR { phone }
// ──────────────────────────────────────────────
exports.sendOTP = async (req, res) => {
  try {
    const { email, phone } = req.body;

    if (!email && !phone) {
      return res.status(400).json({ message: "Email or phone number is required." });
    }

    // Basic email format check
    if (email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        return res.status(400).json({ message: "Enter a valid email address." });
      }
    }

    // Basic phone format check — must start with + and contain 7-15 digits
    if (phone) {
      const phoneRegex = /^\+[1-9]\d{6,14}$/;
      if (!phoneRegex.test(phone)) {
        return res.status(400).json({
          message: "Enter a valid phone number with country code (e.g. +91xxxxxxxxxx).",
        });
      }
    }

    const identifier = email || phone;
    const field = email ? "email" : "phone";

    const otp = generateOTP();

    // Hash OTP before storing
    const salt = await bcrypt.genSalt(10);
    const hashedOTP = await bcrypt.hash(otp, salt);

    if (isMongoConnected()) {
      // Delete previous OTP for this identifier (previous OTP becomes invalid)
      await OTP.deleteMany({ [field]: identifier });

      await OTP.create({
        [field]: identifier,
        otp: hashedOTP,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
      });
    } else {
      // Use in-memory store
      memoryOTPStore.set(identifier, {
        [field]: identifier,
        otp: hashedOTP,
        plainOtp: otp,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
    }

    // Send via correct channel
    let deliveryNotice = "";
    let isSimulation = false;

    if (email) {
      if (process.env.BREVO_API_KEY) {
        try {
          await sendOTPEmail(email, otp);
          deliveryNotice = `Email sent to ${email}`;
        } catch (err) {
          console.warn("Brevo API error:", err.message);
          console.log(`\n========================================`);
          console.log(`📬 [FALLBACK EMAIL OTP] To: ${email} | Code: ${otp}`);
          console.log(`========================================\n`);
          deliveryNotice = `[Simulation] Email service unavailable (${err.message.includes("401") ? "Brevo IP authorization needed" : err.message})`;
          isSimulation = true;
        }
      } else {
        console.log(`\n========================================`);
        console.log(`📬 [EMAIL OTP DISPATCHED] To: ${email} | Code: ${otp}`);
        console.log(`========================================\n`);
        deliveryNotice = `[Dev Simulation] Email logged to console`;
        isSimulation = true;
      }
    } else {
      if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
        try {
          await sendOTPSms(phone, otp);
          deliveryNotice = `SMS sent to ${phone}`;
        } catch (err) {
          console.warn("Twilio API error, falling back to console log:", err.message);
          deliveryNotice = `[Dev Simulation] SMS logged`;
          isSimulation = true;
        }
      } else {
        console.log(`\n========================================`);
        console.log(`📱 [SMS OTP DISPATCHED] To: ${phone} | Code: ${otp}`);
        console.log(`========================================\n`);
        deliveryNotice = `[Dev Simulation] SMS logged to console`;
        isSimulation = true;
      }
    }

    res.json({
      success: true,
      message: `OTP sent successfully to your ${email ? "email" : "phone"}.`,
      deliveryNotice,
      devOtp: isSimulation ? otp : undefined,
    });
  } catch (error) {
    console.error("sendOTP error:", error);
    res.status(500).json({ message: "Failed to send OTP. Please try again." });
  }
};

// ──────────────────────────────────────────────
//  POST /api/auth/verify-otp
//  Body: { email, otp } OR { phone, otp }
// ──────────────────────────────────────────────
exports.verifyOTP = async (req, res) => {
  try {
    const { email, phone, otp } = req.body;

    if (!otp) {
      return res.status(400).json({ message: "OTP is required." });
    }
    if (!email && !phone) {
      return res.status(400).json({ message: "Email or phone number is required." });
    }

    const identifier = email || phone;
    const field = email ? "email" : "phone";

    let record = null;
    if (isMongoConnected()) {
      record = await OTP.findOne({ [field]: identifier });
    } else {
      record = memoryOTPStore.get(identifier);
    }

    if (!record) {
      return res.status(400).json({ message: "OTP not found. Please request a new one." });
    }

    // Check expiry
    if (new Date() > record.expiresAt) {
      if (isMongoConnected()) {
        await OTP.deleteMany({ [field]: identifier });
      } else {
        memoryOTPStore.delete(identifier);
      }
      return res.status(400).json({ message: "OTP has expired. Please request a new one." });
    }

    // Compare against hashed OTP
    const isMatch = await bcrypt.compare(otp, record.otp);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid OTP. Please try again." });
    }

    // Find or create user
    let user = null;
    if (isMongoConnected()) {
      user = await User.findOne({ [field]: identifier });
      if (!user) {
        user = await User.create({ [field]: identifier });
      }
      // Delete OTP after successful verification
      await OTP.deleteMany({ [field]: identifier });
    } else {
      user = memoryUserStore.get(identifier) || {
        _id: "user_" + Math.random().toString(36).substring(2, 9),
        [field]: identifier,
      };
      memoryUserStore.set(identifier, user);
      memoryOTPStore.delete(identifier);
    }

    // Issue JWT
    const jwtSecret = process.env.JWT_SECRET || "default_otp_system_jwt_secret_key_2026";
    const token = jwt.sign(
      { id: user._id },
      jwtSecret,
      { expiresIn: "7d" }
    );

    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        email: user.email || null,
        phone: user.phone || null,
      },
    });
  } catch (error) {
    console.error("verifyOTP error:", error);
    res.status(500).json({ message: "Verification failed. Please try again." });
  }
};

// ──────────────────────────────────────────────
//  GET /api/auth/me
//  Headers: Authorization: Bearer <token>
// ──────────────────────────────────────────────
exports.getMe = async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ message: "No token provided." });
    }

    const token = authHeader.split(" ")[1];
    const jwtSecret = process.env.JWT_SECRET || "default_otp_system_jwt_secret_key_2026";
    const decoded = jwt.verify(token, jwtSecret);

    let user = null;
    if (isMongoConnected()) {
      user = await User.findById(decoded.id).select("-__v");
    } else {
      for (const u of memoryUserStore.values()) {
        if (u._id === decoded.id) {
          user = u;
          break;
        }
      }
    }

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    res.json({
      success: true,
      user: {
        id: user._id,
        email: user.email || null,
        phone: user.phone || null,
      },
    });
  } catch (error) {
    res.status(401).json({ message: "Invalid or expired token." });
  }
};
