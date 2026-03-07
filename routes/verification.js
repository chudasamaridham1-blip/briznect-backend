/**
 * Verification Routes
 * Business verification pipeline
 */

const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { query, getOne, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/verification'),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${uuidv4()}`)
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  next();
};

// ============================================================
// SUBMIT VERIFICATION REQUEST
// ============================================================
router.post('/submit', authenticateToken, upload.single('document'), [
  body('documentType').isIn(['business_license', 'tax_certificate', 'iso_certification', 'import_export_license', 'other']),
], validate, async (req, res) => {
  try {
    const { documentType, notes } = req.body;
    const userId = req.userId;

    // Get user's company
    const user = await getOne('SELECT company_id FROM users WHERE id = $1', [userId]);
    if (!user.company_id) return res.status(400).json({ error: 'No company associated with account' });

    const company = await getOne('SELECT * FROM companies WHERE id = $1', [user.company_id]);
    if (company.verification_status === 'verified') return res.status(400).json({ error: 'Company already verified' });

    // Check for existing pending request
    const existing = await getOne(
      'SELECT id FROM verification_requests WHERE company_id = $1 AND status = $2',
      [user.company_id, 'pending']
    );
    if (existing) return res.status(400).json({ error: 'Verification request already pending' });

    if (!req.file) return res.status(400).json({ error: 'Document required' });

    const documentUrl = `/uploads/verification/${req.file.filename}`;

    const result = await query(
      `INSERT INTO verification_requests (user_id, company_id, document_type, document_url, notes, status, created_at)
       VALUES ($1, $2, $3, $4, $5, 'pending', NOW())
       RETURNING *`,
      [userId, user.company_id, documentType, documentUrl, notes]
    );

    res.status(201).json({ request: result.rows[0] });
  } catch (error) {
    console.error('Verification submit error:', error);
    res.status(500).json({ error: 'Failed to submit verification' });
  }
});

// ============================================================
// GET VERIFICATION STATUS
// ============================================================
router.get('/status', authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;

    const user = await getOne('SELECT company_id FROM users WHERE id = $1', [userId]);
    if (!user.company_id) return res.json({ status: 'none', company: null });

    const company = await getOne('SELECT verification_status, verified_at FROM companies WHERE id = $1', [user.company_id]);

    const request = await getOne(
      `SELECT * FROM verification_requests WHERE company_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [user.company_id]
    );

    res.json({
      status: company?.verification_status || 'none',
      verifiedAt: company?.verified_at,
      lastRequest: request
    });
  } catch (error) {
    console.error('Verification status error:', error);
    res.status(500).json({ error: 'Failed to get status' });
  }
});

// ============================================================
// ADMIN: GET PENDING REQUESTS
// ============================================================
router.get('/admin/pending', authenticateToken, async (req, res) => {
  try {
    // Check if user is admin
    const user = await getOne('SELECT is_admin FROM users WHERE id = $1', [req.userId]);
    if (!user?.is_admin) return res.status(403).json({ error: 'Admin only' });

    const requests = await getAll(
      `SELECT vr.*, c.name as company_name, c.industry, u.first_name, u.last_name, u.email
       FROM verification_requests vr
       JOIN companies c ON vr.company_id = c.id
       JOIN users u ON vr.user_id = u.id
       WHERE vr.status = 'pending'
       ORDER BY vr.created_at ASC`
    );

    res.json({ requests });
  } catch (error) {
    console.error('Get pending error:', error);
    res.status(500).json({ error: 'Failed to get requests' });
  }
});

// ============================================================
// ADMIN: REVIEW VERIFICATION
// ============================================================
router.post('/admin/review', authenticateToken, [
  body('requestId').isUUID(),
  body('action').isIn(['approve', 'reject']),
  body('notes').optional(),
], validate, async (req, res) => {
  try {
    const { requestId, action, notes } = req.body;
    const adminId = req.userId;

    // Check if admin
    const admin = await getOne('SELECT is_admin FROM users WHERE id = $1', [adminId]);
    if (!admin?.is_admin) return res.status(403).json({ error: 'Admin only' });

    const request = await getOne('SELECT * FROM verification_requests WHERE id = $1', [requestId]);
    if (!request || request.status !== 'pending') return res.status(404).json({ error: 'Request not found' });

    const status = action === 'approve' ? 'approved' : 'rejected';

    // Update request
    await query(
      `UPDATE verification_requests SET status = $1, reviewed_by = $2, reviewed_at = NOW(), notes = $3 WHERE id = $4`,
      [status, adminId, notes, requestId]
    );

    // Update company if approved
    if (action === 'approve') {
      await query(
        `UPDATE companies SET verification_status = 'verified', verified_at = NOW() WHERE id = $1`,
        [request.company_id]
      );
    }

    // Notify user
    await query(
      `INSERT INTO notifications (user_id, type, title, message, created_at)
       VALUES ($1, 'verification_update', 'Verification $2', $3, NOW())`,
      [request.user_id, status === 'approved' ? 'Approved' : 'Rejected', 
       status === 'approved' ? 'Congratulations! Your company has been verified.' : `Verification rejected: ${notes || 'Please contact support'}`]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Review error:', error);
    res.status(500).json({ error: 'Failed to review request' });
  }
});

module.exports = { router };
