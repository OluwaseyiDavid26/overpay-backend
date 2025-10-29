const express = require("express");
const router = express.Router();
const {
  createTransaction,
  getTransactions,
} = require("../controllers/transactionController");
const verifyToken = require("../middleware/verifyToken");

// Create a new transaction
router.post("/", verifyToken, createTransaction);

// Get all transactions for logged-in user
router.get("/", verifyToken, getTransactions);

module.exports = router;
