const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

// GET /api/notifications
router.get('/', authenticate, async (req, res) => {
  const { page = 1, unreadOnly } = req.query;
  const limit = 20;
  const offset = (page - 1) * limit;
  try {
    let where = 'WHERE user_id = $1';
    if (unreadOnly === 'true') where += ' AND read_at IS NULL';

    const result = await db.query(
      `SELECT * FROM notifications ${where} ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [req.userId, limit, offset]
    );
    const unreadCount = await db.query(
      'SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL',
      [req.userId]
    );
    const notifications = result.rows.map(n => ({
      ...n,
      read: !!n.read_at,
      time: new Date(n.created_at).toLocaleDateString()
    }));
    res.json({ notifications, unreadCount: parseInt(unreadCount.rows[0].count) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to get notifications' });
  }
});

// POST /api/notifications/mark-read
router.post('/mark-read', authenticate, async (req, res) => {
  const { notificationIds } = req.body;
  if (!notificationIds?.length) return res.status(400).json({ error: 'notificationIds required' });
  try {
    await db.query(
      'UPDATE notifications SET read_at = NOW() WHERE id = ANY($1::uuid[]) AND user_id = $2',
      [notificationIds, req.userId]
    );
    res.json({ message: 'Marked as read' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark notifications as read' });
  }
});

module.exports = { router };
