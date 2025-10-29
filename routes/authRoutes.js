const express = require("express");
const pool = require("../config/db");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const nodemailer = require("nodemailer");
const crypto = require("crypto");

const router = express.Router();

// =============================
// Nodemailer transporter
// =============================
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT),
  secure: true,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// =============================
// REGISTER (Send OTP)
// =============================
router.post("/register", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: "All fields are required" });
  }

  try {
    const existing = await pool.query("SELECT * FROM users WHERE email = $1", [
      email,
    ]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: "User already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpire = new Date(Date.now() + 10 * 60 * 1000); // 10 mins

    const result = await pool.query(
      `INSERT INTO users (name, email, password, balance, is_verified, verify_otp, verify_otp_expire)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [name, email, hashedPassword, 1000, false, otp, otpExpire]
    );

    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to: email,
      subject: "Verify Your Overpay Account",
      html: `<p>Hello ${name},</p>
         <p>Your account verification code is:</p>
         <h2>${otp}</h2>
         <p>This code expires in 10 minutes.</p>`,
    });

    res.json({
      success: true,
      message:
        "OTP sent to your email. Please verify to activate your account.",
    });
  } catch (err) {
    console.error("❌ Register Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// =============================
// VERIFY EMAIL (via OTP)
// =============================
router.post("/verify-otp", async (req, res) => {
  const { email, otp } = req.body;
  if (!email || !otp)
    return res.status(400).json({ error: "Email and OTP are required" });

  try {
    console.log("🔍 Verifying OTP for:", email, "OTP:", otp);

    const result = await pool.query("SELECT * FROM users WHERE email = $1", [
      email,
    ]);

    if (result.rows.length === 0) {
      return res.status(400).json({ error: "User not found" });
    }

    const user = result.rows[0];
    console.log("📋 User data:", {
      email: user.email,
      stored_otp: user.verify_otp,
      input_otp: otp,
      expires: user.verify_otp_expire,
    });

    // Check if OTP matches
    if (user.verify_otp !== otp) {
      return res.status(400).json({ error: "Invalid OTP" });
    }

    // Check if OTP expired
    if (new Date() > new Date(user.verify_otp_expire)) {
      return res.status(400).json({ error: "OTP has expired" });
    }

    // Update user as verified
    await pool.query(
      "UPDATE users SET is_verified = true, verify_otp = NULL, verify_otp_expire = NULL WHERE email = $1",
      [email]
    );

    res.json({ success: true, message: "Account verified successfully!" });
  } catch (err) {
    console.error("❌ Verify OTP Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// =============================
// LOGIN
// =============================
router.post("/login", async (req, res) => {
  const { email, password } = req.body;

  try {
    const result = await pool.query("SELECT * FROM users WHERE email = $1", [
      email,
    ]);
    const user = result.rows[0];
    if (!user) return res.status(400).json({ error: "Invalid credentials" });
    if (!user.is_verified)
      return res.status(400).json({ error: "Please verify your email first." });

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword)
      return res.status(400).json({ error: "Invalid credentials" });

    const accessToken = jwt.sign(
      { id: user.id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: "15m" }
    );
    const refreshToken = jwt.sign(
      { id: user.id, email: user.email },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: "7d" }
    );

    await pool.query("UPDATE users SET refresh_token = $1 WHERE id = $2", [
      refreshToken,
      user.id,
    ]);

    res
      .cookie("refreshToken", refreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        maxAge: 7 * 24 * 60 * 60 * 1000,
      })
      .json({
        success: true,
        message: "Login successful",
        accessToken,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          balance: user.balance,
        },
      });
  } catch (err) {
    console.error("❌ Login Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// =============================
// FORGOT PASSWORD (Send OTP)
// =============================
router.post("/forgot-password", async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Email is required" });

  try {
    const result = await pool.query("SELECT * FROM users WHERE email = $1", [
      email,
    ]);
    const user = result.rows[0];
    if (!user) return res.status(404).json({ error: "User not found" });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpire = new Date(Date.now() + 10 * 60 * 1000);

    await pool.query(
      `UPDATE users SET reset_otp = $1, reset_otp_expire = $2 WHERE email = $3`,
      [otp, otpExpire, email]
    );

    await transporter.sendMail({
      from: `"Overpay Support" <${process.env.SMTP_USER}>`,
      to: email,
      subject: "Password Reset Code",
      html: `<p>Hello ${user.name || "User"},</p>
         <p>Your password reset code is:</p>
         <h2>${otp}</h2>
         <p>This code will expire in 10 minutes.</p>`,
    });

    res.json({ success: true, message: "OTP sent to your email." });
  } catch (err) {
    console.error("❌ Forgot Password Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// =============================
// RESET PASSWORD (with OTP)
// =============================
router.post("/reset-password", async (req, res) => {
  const { email, otp, password } = req.body;
  if (!email || !otp || !password)
    return res.status(400).json({ error: "All fields are required" });

  try {
    const result = await pool.query(`SELECT * FROM users WHERE email = $1`, [
      email,
    ]);
    const user = result.rows[0];

    if (!user) return res.status(404).json({ error: "User not found" });

    // Check if OTP matches
    if (user.reset_otp !== otp) {
      return res.status(400).json({ error: "Invalid OTP" });
    }

    // Check if OTP expired
    if (new Date() > new Date(user.reset_otp_expire)) {
      return res.status(400).json({ error: "OTP has expired" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await pool.query(
      `UPDATE users SET password = $1, reset_otp = NULL, reset_otp_expire = NULL WHERE email = $2`,
      [hashedPassword, email]
    );

    res.json({ success: true, message: "Password reset successfully!" });
  } catch (err) {
    console.error("❌ Reset Password Error:", err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
