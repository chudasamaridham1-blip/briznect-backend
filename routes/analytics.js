const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

// GET /api/analytics
router.get('/', authenticate, async (req, res) => {
  try {
    const profileViews = await db.query(
      `SELECT COUNT(*) as total,
        COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days') as last7,
        COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '30 days') as last30
       FROM analytics_events WHERE target_id = $1 AND event_type = 'profile_view'`,
      [req.userId]
    );

    const postImpressions = await db.query(
      `SELECT COUNT(*) as total,
        COUNT(*) FILTER (WHERE ae.created_at > NOW() - INTERVAL '7 days') as last7,
        COUNT(*) FILTER (WHERE ae.created_at > NOW() - INTERVAL '30 days') as last30
       FROM analytics_events ae
       JOIN posts p ON p.id = ae.target_id
       WHERE p.author_id = $1 AND ae.event_type = 'post_view'`,
      [req.userId]
    );

    const engagement = await db.query(
      `SELECT
        (SELECT COALESCE(SUM(likes_count),0) FROM posts WHERE author_id = $1) as total_likes,
        (SELECT COALESCE(SUM(comments_count),0) FROM posts WHERE author_id = $1) as total_comments,
        (SELECT COALESCE(SUM(shares_count),0) FROM posts WHERE author_id = $1) as total_shares,
        (SELECT connections_count FROM users WHERE id = $1) as connections`,
      [req.userId]
    );

    const e = engagement.rows[0];
    res.json({
      profileViews: {
        total: parseInt(profileViews.rows[0].total) || 0,
        last7Days: parseInt(profileViews.rows[0].last7) || 0,
        last30Days: parseInt(profileViews.rows[0].last30) || 0
      },
      postImpressions: {
        total: parseInt(postImpressions.rows[0].total) || 0,
        last7Days: parseInt(postImpressions.rows[0].last7) || 0,
        last30Days: parseInt(postImpressions.rows[0].last30) || 0
      },
      engagement: {
        totalLikes: parseInt(e.total_likes) || 0,
        totalComments: parseInt(e.total_comments) || 0,
        totalShares: parseInt(e.total_shares) || 0,
        connections: parseInt(e.connections) || 0
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to get analytics' });
  }
});

module.exports = { router };
