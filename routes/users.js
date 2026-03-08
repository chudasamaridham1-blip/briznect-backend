const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

// GET /api/users/suggestions
router.get('/suggestions', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT u.id, u.first_name, u.last_name, u.title, u.company, u.industry, u.location, u.type, u.verified, u.avatar,
        (SELECT COUNT(*) FROM connections c2 WHERE (c2.requester_id = $1 OR c2.receiver_id = $1) AND c2.status = 'accepted') AS mutual
       FROM users u
       WHERE u.id != $1
         AND u.id NOT IN (
           SELECT CASE WHEN requester_id = $1 THEN receiver_id ELSE requester_id END
           FROM connections WHERE requester_id = $1 OR receiver_id = $1
         )
       ORDER BY u.created_at DESC LIMIT 20`,
      [req.userId]
    );
    const suggestions = result.rows.map(u => ({
      ...u,
      name: `${u.first_name} ${u.last_name}`,
      initials: `${u.first_name[0]}${u.last_name[0]}`.toUpperCase(),
      mutual: parseInt(u.mutual) || 0
    }));
    res.json({ suggestions });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to get suggestions' });
  }
});

// GET /api/users/connections/pending
router.get('/connections/pending', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT c.id, c.message, c.created_at,
        u.id as user_id, u.first_name, u.last_name, u.company, u.industry, u.avatar
       FROM connections c
       JOIN users u ON u.id = c.requester_id
       WHERE c.receiver_id = $1 AND c.status = 'pending'
       ORDER BY c.created_at DESC`,
      [req.userId]
    );
    res.json({ pending: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get pending requests' });
  }
});

// POST /api/users/connect
router.post('/connect', authenticate, async (req, res) => {
  const { userId, message } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId required' });
  try {
    await db.query(
      `INSERT INTO connections (requester_id, receiver_id, message) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [req.userId, userId, message || null]
    );
    // Create notification
    await db.query(
      `INSERT INTO notifications (user_id, type, title, message) VALUES ($1, 'connection', 'New connection request', $2)`,
      [userId, `Someone wants to connect with you`]
    );
    res.json({ message: 'Connection request sent!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to send connection request' });
  }
});

// POST /api/users/connect/respond
router.post('/connect/respond', authenticate, async (req, res) => {
  const { connectionId, action } = req.body;
  if (!connectionId || !['accept', 'decline'].includes(action)) {
    return res.status(400).json({ error: 'connectionId and action (accept/decline) required' });
  }
  try {
    const status = action === 'accept' ? 'accepted' : 'declined';
    const result = await db.query(
      `UPDATE connections SET status = $1, updated_at = NOW() WHERE id = $2 AND receiver_id = $3 RETURNING requester_id`,
      [status, connectionId, req.userId]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Connection not found' });

    if (action === 'accept') {
      await db.query(`UPDATE users SET connections_count = connections_count + 1 WHERE id IN ($1, $2)`, [req.userId, result.rows[0].requester_id]);
    }
    res.json({ message: `Connection ${status}` });
  } catch (err) {
    res.status(500).json({ error: 'Failed to respond to connection' });
  }
});

// PUT /api/users/profile
router.put('/profile', authenticate, async (req, res) => {
  const { firstName, lastName, company, title, industry, location, country, bio, website, phone } = req.body;
  try {
    const result = await db.query(
      `UPDATE users SET
        first_name = COALESCE($1, first_name),
        last_name = COALESCE($2, last_name),
        company = COALESCE($3, company),
        title = COALESCE($4, title),
        industry = COALESCE($5, industry),
        location = COALESCE($6, location),
        country = COALESCE($7, country),
        bio = COALESCE($8, bio),
        website = COALESCE($9, website),
        phone = COALESCE($10, phone),
        updated_at = NOW()
       WHERE id = $11
       RETURNING id, email, first_name, last_name, company, title, industry, location, country, bio, website, phone, avatar, type, verified`,
      [firstName, lastName, company, title, industry, location, country, bio, website, phone, req.userId]
    );
    res.json({ user: result.rows[0], message: 'Profile updated' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// GET /api/users/:id/connections
router.get('/:id/connections', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT u.id, u.first_name, u.last_name, u.company, u.title, u.avatar
       FROM connections c
       JOIN users u ON u.id = CASE WHEN c.requester_id = $1 THEN c.receiver_id ELSE c.requester_id END
       WHERE (c.requester_id = $1 OR c.receiver_id = $1) AND c.status = 'accepted'`,
      [req.params.id]
    );
    res.json({ connections: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get connections' });
  }
});

// GET /api/users/:id
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, email, first_name, last_name, company, title, industry, location, country, bio, website, avatar, type, verified, connections_count, created_at FROM users WHERE id = $1`,
      [req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'User not found' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Failed to get user' });
  }
});

module.exports = { router };
