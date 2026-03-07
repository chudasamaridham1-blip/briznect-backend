/**
 * Users Routes
 * User profiles, connections, network management
 */

const express = require('express');
const { body, validationResult } = require('express-validator');
const { query, getOne, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');
const { sendNewConnectionEmail } = require('../services/email');

const router = express.Router();

// Validation middleware
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  next();
};

// ============================================================
// GET USER PROFILE
// ============================================================
router.get('/:id', async (req, res) => {
  try {
    const userId = req.params.id;

    const user = await getOne(
      `SELECT u.id, u.first_name, u.last_name, u.title, u.industry, u.location, u.country,
              u.bio, u.avatar_url, u.phone, u.linkedin_url, u.skills, u.subscription_tier,
              u.created_at, c.id as company_id, c.name as company_name, c.logo_url, 
              c.verification_status, c.industry as company_industry
       FROM users u
       LEFT JOIN companies c ON u.company_id = c.id
       WHERE u.id = $1`,
      [userId]
    );

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Get connection count
    const connectionCount = await getOne(
      `SELECT COUNT(*) as count FROM connections 
       WHERE (requester_id = $1 OR recipient_id = $1) AND status = 'accepted'`,
      [userId]
    );

    // Track profile view if authenticated
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const jwt = require('jsonwebtoken');
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'briznect-secret-key');
        if (decoded.userId !== userId) {
          await query(
            'INSERT INTO profile_views (viewer_id, viewed_id, created_at) VALUES ($1, $2, NOW())',
            [decoded.userId, userId]
          );
        }
      } catch (e) {}
    }

    res.json({
      user: {
        id: user.id,
        firstName: user.first_name,
        lastName: user.last_name,
        title: user.title,
        industry: user.industry,
        location: user.location,
        country: user.country,
        bio: user.bio,
        avatarUrl: user.avatar_url,
        phone: user.phone,
        linkedinUrl: user.linkedin_url,
        skills: user.skills,
        verified: user.verification_status === 'verified',
        memberSince: user.created_at,
        connectionsCount: parseInt(connectionCount.count),
        company: user.company_id ? {
          id: user.company_id,
          name: user.company_name,
          logoUrl: user.logo_url,
          industry: user.company_industry,
          verified: user.verification_status === 'verified'
        } : null
      }
    });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ error: 'Failed to get user' });
  }
});

// ============================================================
// UPDATE USER PROFILE
// ============================================================
router.put('/profile', authenticateToken, [
  body('firstName').optional().trim().escape(),
  body('lastName').optional().trim().escape(),
  body('title').optional().trim(),
  body('industry').optional().trim(),
  body('location').optional().trim(),
  body('bio').optional().trim(),
  body('skills').optional().isArray(),
], validate, async (req, res) => {
  try {
    const { firstName, lastName, title, industry, location, bio, skills, phone, linkedinUrl } = req.body;
    const userId = req.userId;

    await query(
      `UPDATE users SET 
        first_name = COALESCE($1, first_name),
        last_name = COALESCE($2, last_name),
        title = COALESCE($3, title),
        industry = COALESCE($4, industry),
        location = COALESCE($5, location),
        bio = COALESCE($6, bio),
        skills = COALESCE($7, skills),
        phone = COALESCE($8, phone),
        linkedin_url = COALESCE($9, linkedin_url),
        updated_at = NOW()
       WHERE id = $10`,
      [firstName, lastName, title, industry, location, bio, skills, phone, linkedinUrl, userId]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// ============================================================
// GET CONNECTIONS
// ============================================================
router.get('/:id/connections', async (req, res) => {
  try {
    const userId = req.params.id;
    const { status = 'accepted' } = req.query;

    const connections = await getAll(
      `SELECT c.id, c.created_at,
        CASE WHEN c.requester_id = $1 THEN c.recipient_id ELSE c.requester_id END as connected_user_id,
        u.first_name, u.last_name, u.title, u.avatar_url, u.industry, u.location,
        c2.name as company_name, c2.logo_url
       FROM connections c
       JOIN users u ON u.id = CASE WHEN c.requester_id = $1 THEN c.recipient_id ELSE c.requester_id END
       LEFT JOIN companies c2 ON u.company_id = c2.id
       WHERE (c.requester_id = $1 OR c.recipient_id = $1) AND c.status = $2
       ORDER BY c.responded_at DESC`,
      [userId, status]
    );

    res.json({
      connections: connections.map(c => ({
        id: c.id,
        user: {
          id: c.connected_user_id,
          firstName: c.first_name,
          lastName: c.last_name,
          title: c.title,
          avatarUrl: c.avatar_url,
          industry: c.industry,
          location: c.location
        },
        company: c.company_name ? { name: c.company_name, logoUrl: c.logo_url } : null,
        connectedAt: c.responded_at || c.created_at
      }))
    });
  } catch (error) {
    console.error('Get connections error:', error);
    res.status(500).json({ error: 'Failed to get connections' });
  }
});

// ============================================================
// SEND CONNECTION REQUEST
// ============================================================
router.post('/connect', authenticateToken, [
  body('userId').isUUID(),
  body('message').optional().trim(),
], validate, async (req, res) => {
  try {
    const { userId: recipientId, message } = req.body;
    const requesterId = req.userId;

    if (requesterId === recipientId) {
      return res.status(400).json({ error: 'Cannot connect with yourself' });
    }

    // Check if connection already exists
    const existing = await getOne(
      `SELECT id, status FROM connections 
       WHERE (requester_id = $1 AND recipient_id = $2) OR (requester_id = $2 AND recipient_id = $1)`,
      [requesterId, recipientId]
    );

    if (existing) {
      if (existing.status === 'accepted') {
        return res.status(400).json({ error: 'Already connected' });
      }
      if (existing.status === 'pending') {
        return res.status(400).json({ error: 'Connection request already sent' });
      }
    }

    // Create connection request
    await query(
      `INSERT INTO connections (requester_id, recipient_id, message, created_at)
       VALUES ($1, $2, $3, NOW())`,
      [requesterId, recipientId, message]
    );

    // Create notification
    const requester = await getOne('SELECT first_name, last_name FROM users WHERE id = $1', [requesterId]);
    const recipient = await getOne('SELECT email, first_name FROM users WHERE id = $1', [recipientId]);

    await query(
      `INSERT INTO notifications (user_id, type, title, message, data, created_at)
       VALUES ($1, 'connection_request', 'New Connection Request', $2, $3, NOW())`,
      [recipientId, `${requester.first_name} ${requester.last_name} wants to connect with you`, JSON.stringify({ requesterId })]
    );

    // Send email
    sendNewConnectionEmail(recipient.email, recipient.first_name, `${requester.first_name} ${requester.last_name}`).catch(console.error);

    res.json({ success: true, message: 'Connection request sent' });
  } catch (error) {
    console.error('Send connection error:', error);
    res.status(500).json({ error: 'Failed to send connection request' });
  }
});

// ============================================================
// RESPOND TO CONNECTION REQUEST
// ============================================================
router.post('/connect/respond', authenticateToken, [
  body('connectionId').isUUID(),
  body('action').isIn(['accept', 'decline']),
], validate, async (req, res) => {
  try {
    const { connectionId, action } = req.body;
    const userId = req.userId;

    // Verify user is the recipient
    const connection = await getOne(
      'SELECT * FROM connections WHERE id = $1 AND recipient_id = $2',
      [connectionId, userId]
    );

    if (!connection) {
      return res.status(404).json({ error: 'Connection request not found' });
    }

    if (action === 'accept') {
      await query(
        `UPDATE connections SET status = 'accepted', responded_at = NOW() WHERE id = $1`,
        [connectionId]
      );

      // Notify requester
      const recipient = await getOne('SELECT first_name, last_name FROM users WHERE id = $1', [userId]);
      await query(
        `INSERT INTO notifications (user_id, type, title, message, created_at)
         VALUES ($1, 'connection_accepted', 'Connection Accepted', $2, NOW())`,
        [connection.requester_id, `${recipient.first_name} ${recipient.last_name} accepted your connection request`]
      );
    } else {
      await query(`UPDATE connections SET status = 'declined', responded_at = NOW() WHERE id = $1`, [connectionId]);
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Respond to connection error:', error);
    res.status(500).json({ error: 'Failed to respond to connection request' });
  }
});

// ============================================================
// GET PENDING CONNECTION REQUESTS
// ============================================================
router.get('/connections/pending', authenticateToken, async (req, res) => {
  try {
    const requests = await getAll(
      `SELECT c.id, c.message, c.created_at, u.id as requester_id, 
              u.first_name, u.last_name, u.title, u.avatar_url, u.industry,
              c2.name as company_name
       FROM connections c
       JOIN users u ON c.requester_id = u.id
       LEFT JOIN companies c2 ON u.company_id = c2.id
       WHERE c.recipient_id = $1 AND c.status = 'pending'
       ORDER BY c.created_at DESC`,
      [req.userId]
    );

    res.json({
      requests: requests.map(r => ({
        id: r.id,
        message: r.message,
        requestedAt: r.created_at,
        requester: {
          id: r.requester_id,
          firstName: r.first_name,
          lastName: r.last_name,
          title: r.title,
          avatarUrl: r.avatar_url,
          industry: r.industry,
          company: r.company_name
        }
      }))
    });
  } catch (error) {
    console.error('Get pending requests error:', error);
    res.status(500).json({ error: 'Failed to get pending requests' });
  }
});

// ============================================================
// REMOVE CONNECTION
// ============================================================
router.delete('/connections/:id', authenticateToken, async (req, res) => {
  try {
    const connectionId = req.params.id;

    await query(
      `DELETE FROM connections WHERE id = $1 AND (requester_id = $2 OR recipient_id = $2)`,
      [connectionId, req.userId]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Remove connection error:', error);
    res.status(500).json({ error: 'Failed to remove connection' });
  }
});

// ============================================================
// GET SUGGESTED CONNECTIONS
// ============================================================
router.get('/suggestions', authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const { limit = 10 } = req.query;

    // Get user's industry
    const user = await getOne('SELECT industry, company_id FROM users WHERE id = $1', [userId]);

    // Find users in same industry who are not connected
    const suggestions = await getAll(
      `SELECT u.id, u.first_name, u.last_name, u.title, u.avatar_url, u.industry, u.location,
              c.name as company_name
       FROM users u
       LEFT JOIN companies c ON u.company_id = c.id
       WHERE u.id != $1
         AND u.id NOT IN (
           SELECT CASE WHEN requester_id = $1 THEN recipient_id ELSE requester_id END
           FROM connections WHERE requester_id = $1 OR recipient_id = $1
         )
         AND (u.industry = $2 OR c.industry = $2)
       ORDER BY u.connections DESC
       LIMIT $3`,
      [userId, user.industry, limit]
    );

    res.json({ suggestions });
  } catch (error) {
    console.error('Get suggestions error:', error);
    res.status(500).json({ error: 'Failed to get suggestions' });
  }
});

module.exports = { router };
