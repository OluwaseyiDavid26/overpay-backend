require("dotenv").config(); // ✅ Load env vars first

const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const pool = require("./config/db"); // ✅ PostgreSQL pool

const authRoutes = require("./routes/authRoutes");
const transactionRoutes = require("./routes/transactionRoutes");
const notificationRoutes = require("./routes/notifications");

const app = express();

// ✅ Middleware setup
app.use(
  cors({
    origin: "http://localhost:5173",
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json());
app.use(cookieParser()); // ✅ must be before routes

// ✅ API Routes
app.use("/api/auth", authRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/notifications", notificationRoutes);

// ✅ Default route
app.get("/", (req, res) => {
  res.send("Money Transfer API is running with PostgreSQL 🚀");
});

const PORT = process.env.PORT || 3500;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
