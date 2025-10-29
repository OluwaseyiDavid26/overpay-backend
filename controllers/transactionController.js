// controllers/transactionController.js
const pool = require("../config/db");

const createTransaction = async (req, res) => {
  const client = await pool.connect();

  try {
    const { type, amount, recipientEmail } = req.body;
    const userId = req.user.id;
    const numericAmount = Number(amount);

    if (!type || numericAmount <= 0) {
      return res.status(400).json({ message: "Invalid transaction" });
    }

    await client.query("BEGIN");

    const userRes = await client.query("SELECT * FROM users WHERE id = $1", [
      userId,
    ]);
    const user = userRes.rows[0];
    if (!user) throw new Error("User not found");

    let transaction;

    // ✅ Deposit
    if (type === "deposit") {
      const newBalance = user.balance + numericAmount;
      await client.query("UPDATE users SET balance = $1 WHERE id = $2", [
        newBalance,
        userId,
      ]);

      transaction = await client.query(
        `INSERT INTO transactions (user_id, type, amount, status)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [userId, "deposit", numericAmount, "completed"]
      );

      await client.query(
        `INSERT INTO notifications (user_id, type, message)
         VALUES ($1, $2, $3)`,
        [userId, "deposit", `You deposited ₦${numericAmount}`]
      );
    }

    // ✅ Withdrawal
    else if (type === "withdrawal") {
      if (user.balance < numericAmount) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Insufficient balance" });
      }

      const newBalance = user.balance - numericAmount;
      await client.query("UPDATE users SET balance = $1 WHERE id = $2", [
        newBalance,
        userId,
      ]);

      transaction = await client.query(
        `INSERT INTO transactions (user_id, type, amount, status)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [userId, "withdrawal", numericAmount, "completed"]
      );

      await client.query(
        `INSERT INTO notifications (user_id, type, message)
         VALUES ($1, $2, $3)`,
        [userId, "withdrawal", `You withdrew ₦${numericAmount}`]
      );
    }

    // ✅ Transfer (fix here)
    else if (type === "transfer") {
      const recipientRes = await client.query(
        "SELECT * FROM users WHERE email = $1",
        [recipientEmail]
      );
      const recipient = recipientRes.rows[0];
      if (!recipient) throw new Error("Recipient not found");
      if (user.balance < numericAmount) throw new Error("Insufficient balance");

      // deduct sender
      await client.query(
        "UPDATE users SET balance = balance - $1 WHERE id = $2",
        [numericAmount, userId]
      );

      // credit recipient
      await client.query(
        "UPDATE users SET balance = balance + $1 WHERE id = $2",
        [numericAmount, recipient.id]
      );

      // sender transaction
      await client.query(
        `INSERT INTO transactions (user_id, type, amount, recipient_id, status)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, "transfer", numericAmount, recipient.id, "completed"]
      );

      // ✅ recipient transaction record
      await client.query(
        `INSERT INTO transactions (user_id, type, amount, recipient_id, status)
         VALUES ($1, $2, $3, $4, $5)`,
        [recipient.id, "deposit", numericAmount, userId, "completed"]
      );

      // notifications
      await client.query(
        `INSERT INTO notifications (user_id, type, message)
         VALUES ($1, $2, $3)`,
        [
          recipient.id,
          "transfer",
          `You received ₦${numericAmount} from ${user.name}`,
        ]
      );
      await client.query(
        `INSERT INTO notifications (user_id, type, message)
         VALUES ($1, $2, $3)`,
        [user.id, "transfer", `You sent ₦${numericAmount} to ${recipient.name}`]
      );

      transaction = { rows: [{ type: "transfer", amount: numericAmount }] };
    }

    await client.query("COMMIT");

    res.status(201).json({
      message: `${type} successful`,
      transaction: transaction.rows[0],
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Transaction Error:", err);
    res.status(500).json({ message: err.message });
  } finally {
    client.release();
  }
};

// ✅ Fetch all user transactions
const getTransactions = async (req, res) => {
  try {
    const userId = req.user.id;
    const { type } = req.query;

    let query = "SELECT * FROM transactions WHERE user_id = $1";
    const params = [userId];

    if (type) {
      query += " AND type = $2";
      params.push(type);
    }

    query += " ORDER BY created_at DESC";

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error("❌ GetTransactions Error:", err);
    res.status(500).json({ message: err.message });
  }
};

module.exports = { createTransaction, getTransactions };
