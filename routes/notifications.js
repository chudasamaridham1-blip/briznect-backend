/**
 * Notifications Routes
 */

const express = require('express');
const { query, getOne, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');

const router = express.Router();

// ============================================================
// GET NOTIFICATIONS
// ============================================================
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { page = 1, limit = 20, unreadOnly = false } = req.query;
    const offset = (page - 1) * limit;

    let queryText = 'SELECT * FROM notifications WHERE user_id = $1';
    const params = [req.userId];

    if (unreadOnly === 'true') {
      queryText += ' AND read_at IS NULL';
    }

    queryText += ' ORDER BY created_at DESC LIMIT $2 OFFSET $3';
    params.push(limit, offset);

    const notifications = await getAll(queryText, params);

    const unreadCount = await getOne(
      'SELECT COUNT(*) as count FROM notifications WHERE user_id = $1 AND read_at IS NULL',
      [req.userId]
    );

    res.json({
      notifications,
      unreadCount: parseInt(unreadCount.count)
    });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ error: 'Failed to get notifications' });
  }
});

// ============================================================
// MARK AS READ
// ============================================================
router.post('/mark-read', authenticateToken, async (req, res) => {
  try {
    const { notificationIds } = req.body;

    if (notificationIds && notificationIds.length > 0) {
      const ids = notificationIds.join("','");
      await query(`UPDATE notifications SET read_at = NOW() WHERE id IN ('${ids}') AND user_id = $1`, [req.userId]);
    } else {
      await query('UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL', [req.userId]);
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Mark read error:', error);
    res.status(500).json({ error: 'Failed to mark as read' });
  }
});

// ============================================================
// DELETE NOTIFICATION
// ============================================================
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    await query('DELETE FROM notifications WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
    res.json({ success: true });
  } catch (error) {
    console.error('Delete notification error:', error);
    res.status(500).json({ error: 'Failed to delete notification' });
  }
});

module.exports = { router };
