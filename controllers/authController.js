const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const pool = require("../config/db");

// ✅ Mail Transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT),
  secure: true,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// ✅ Utility: Generate OTP (PLAIN - NOT HASHED)
const generateOtp = () => {
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const expires = new Date(Date.now() + 10 * 60 * 1000); // 10 mins
  return { otp, expires };
};

// ✅ REGISTER NEW USER (with OTP email verification)
const register = async (req, res) => {
  const { name, email, password } = req.body;
  try {
    if (!name || !email || !password)
      return res.status(400).json({ error: "All fields are required" });

    const existing = await pool.query("SELECT * FROM users WHERE email=$1", [
      email,
    ]);
    if (existing.rows.length)
      return res.status(400).json({ error: "User already exists" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const { otp, expires } = generateOtp();

    // Store PLAIN OTP (not hashed)
    const result = await pool.query(
      `INSERT INTO users (name, email, password, balance, is_verified, verify_token, verify_token_expires)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, email`,
      [name, email, hashedPassword, 1000, false, otp, expires]
    );

    const user = result.rows[0];

    // ✉️ Send Verification Email
    await transporter.sendMail({
      from: `"Overpay" <${process.env.SMTP_USER}>`,
      to: email,
      subject: "Verify your Overpay account",
      html: `
        <h3>Welcome to Overpay, ${name}!</h3>
        <p>Your verification code is:</p>
        <h2>${otp}</h2>
        <p>This code will expire in 10 minutes.</p>
      `,
    });

    res.status(201).json({
      success: true,
      message:
        "Account created successfully. Verification code sent to your email.",
      user,
    });
  } catch (err) {
    console.error("REGISTER ERROR:", err);
    res.status(500).json({ error: "Server error during registration." });
  }
};

// ✅ VERIFY ACCOUNT USING OTP
const verifyAccount = async (req, res) => {
  const { email, otp } = req.body;
  try {
    if (!email || !otp)
      return res.status(400).json({ message: "Email and OTP are required" });

    // Compare PLAIN OTP directly
    const result = await pool.query(
      "SELECT * FROM users WHERE email=$1 AND verify_token=$2 AND verify_token_expires > NOW()",
      [email, otp]
    );

    if (result.rows.length === 0)
      return res.status(400).json({ message: "Invalid or expired OTP." });

    await pool.query(
      "UPDATE users SET is_verified=$1, verify_token=NULL, verify_token_expires=NULL WHERE email=$2",
      [true, email]
    );

    res.json({ success: true, message: "Account verified successfully." });
  } catch (err) {
    console.error("VERIFY ERROR:", err);
    res.status(500).json({ message: "Server error." });
  }
};

// ✅ LOGIN USER
const login = async (req, res) => {
  const { email, password } = req.body;
  try {
    const userResult = await pool.query("SELECT * FROM users WHERE email=$1", [
      email,
    ]);
    const user = userResult.rows[0];
    if (!user) return res.status(400).json({ error: "Invalid credentials" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ error: "Invalid credentials" });

    if (!user.is_verified)
      return res
        .status(403)
        .json({ error: "Please verify your email before logging in." });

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

    await pool.query("UPDATE users SET refresh_token=$1 WHERE id=$2", [
      refreshToken,
      user.id,
    ]);

    res.json({
      success: true,
      message: "Login successful",
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        balance: user.balance,
      },
    });
  } catch (err) {
    console.error("LOGIN ERROR:", err);
    res.status(500).json({ error: "Server error during login." });
  }
};

// ✅ FORGOT PASSWORD (Send OTP)
const forgotPassword = async (req, res) => {
  const { email } = req.body;
  try {
    const userResult = await pool.query("SELECT * FROM users WHERE email=$1", [
      email,
    ]);
    const user = userResult.rows[0];
    if (!user)
      return res.status(404).json({ message: "No account with that email." });

    const { otp, expires } = generateOtp();

    // Store PLAIN OTP
    await pool.query(
      "UPDATE users SET reset_token=$1, reset_token_expires=$2 WHERE id=$3",
      [otp, expires, user.id]
    );

    await transporter.sendMail({
      from: `"Overpay Support" <${process.env.SMTP_USER}>`,
      to: email,
      subject: "Your Overpay Password Reset Code",
      html: `
        <h3>Password Reset Request</h3>
        <p>Your password reset code is:</p>
        <h2>${otp}</h2>
        <p>This code will expire in 10 minutes.</p>
      `,
    });

    res.json({
      success: true,
      message: "A password reset code has been sent to your email.",
    });
  } catch (err) {
    console.error("FORGOT PASSWORD ERROR:", err);
    res.status(500).json({ message: "Server error." });
  }
};

// ✅ RESET PASSWORD USING OTP
const resetPassword = async (req, res) => {
  const { email, otp, newPassword } = req.body;
  try {
    if (!email || !otp || !newPassword)
      return res.status(400).json({ message: "All fields are required" });

    // Compare PLAIN OTP directly
    const result = await pool.query(
      "SELECT * FROM users WHERE email=$1 AND reset_token=$2 AND reset_token_expires > NOW()",
      [email, otp]
    );

    if (result.rows.length === 0)
      return res.status(400).json({ message: "Invalid or expired OTP." });

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await pool.query(
      "UPDATE users SET password=$1, reset_token=NULL, reset_token_expires=NULL WHERE email=$2",
      [hashedPassword, email]
    );

    res.json({
      success: true,
      message: "Password reset successful. You can now log in.",
    });
  } catch (err) {
    console.error("RESET PASSWORD ERROR:", err);
    res.status(500).json({ message: "Server error." });
  }
};

// ✅ GET PROFILE
const getProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const result = await pool.query(
      "SELECT id, name, email, balance FROM users WHERE id=$1",
      [userId]
    );
    if (result.rows.length === 0)
      return res.status(404).json({ message: "User not found" });

    res.json(result.rows[0]);
  } catch (err) {
    console.error("PROFILE ERROR:", err);
    res.status(500).json({ message: "Server error." });
  }
};

module.exports = {
  register,
  verifyAccount,
  login,
  forgotPassword,
  resetPassword,
  getProfile,
};
