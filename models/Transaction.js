const mongoose = require("mongoose");

const transactionSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 10,
    },
    status: {
      type: String,
      enum: ["pending", "completed", "failed"],
      default: "pending",
    },
  },
  { timestamps: true }
);

const Transaction = mongoose.model("Transaction", transactionSchema);

module.exports = Transaction;

// models Transaction.js

// const mongoose = require("mongoose");

// const transactionSchema = new mongoose.Schema(
//   {
//     user: {
//       type: mongoose.Schema.Types.ObjectId,
//       ref: "User",
//       required: true,
//     },
//     type: {
//       type: String,
//       enum: ["deposit", "withdrawal", "transfer"],
//       required: true,
//     },
//     amount: {
//       type: Number,
//       required: true,
//     },
//     recipient: {
//       type: String, // email or account number for transfers
//     },
//   },
//   { timestamps: true }
// );

// const Transaction = mongoose.model("Transaction", transactionSchema);

// module.exports = Transaction;
