const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.]/g, '_')}`)
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['.pdf', '.jpg', '.jpeg', '.png'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error('Only PDF, JPG, PNG files allowed'));
  }
});

// POST /api/verification/submit
router.post('/submit', authenticate, upload.single('document'), async (req, res) => {
  const { documentType, notes } = req.body;
  if (!req.file) return res.status(400).json({ error: 'Document file required' });
  if (!documentType) return res.status(400).json({ error: 'Document type required' });

  try {
    const documentUrl = `/uploads/${req.file.filename}`;
    await db.query(
      `INSERT INTO verifications (user_id, document_type, document_url, notes) VALUES ($1,$2,$3,$4)`,
      [req.userId, documentType, documentUrl, notes || null]
    );
    await db.query(
      `UPDATE users SET verification_status = 'pending' WHERE id = $1`,
      [req.userId]
    );
    res.json({ message: 'Verification submitted! We will review within 2-3 business days.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to submit verification' });
  }
});

// GET /api/verification/status
router.get('/status', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT v.*, u.verification_status FROM verifications v
       RIGHT JOIN users u ON u.id = v.user_id
       WHERE u.id = $1
       ORDER BY v.created_at DESC LIMIT 1`,
      [req.userId]
    );
    res.json(result.rows[0] || { verification_status: 'unverified' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get verification status' });
  }
});

module.exports = { router };
