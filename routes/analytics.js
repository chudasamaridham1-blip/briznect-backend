/**
 * Analytics Routes
 * User analytics, profile views, post performance
 */

const express = require('express');
const { query, getOne, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');

const router = express.Router();

// ============================================================
// GET USER ANALYTICS
// ============================================================
router.get('/', authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;

    // Profile views
    const profileViews = await getOne(
      `SELECT COUNT(*) as total, 
              COUNT(DISTINCT DATE(created_at)) as days,
              COUNT(CASE WHEN created_at > NOW() - INTERVAL '7 days' THEN 1 END) as last_7_days,
              COUNT(CASE WHEN created_at > NOW() - INTERVAL '30 days' THEN 1 END) as last_30_days
       FROM profile_views WHERE viewed_id = $1`,
      [userId]
    );

    // Post impressions
    const postImpressions = await getOne(
      `SELECT COUNT(*) as total,
              COUNT(DISTINCT DATE(created_at)) as days,
              COUNT(CASE WHEN created_at > NOW() - INTERVAL '7 days' THEN 1 END) as last_7_days,
              COUNT(CASE WHEN created_at > NOW() - INTERVAL '30 days' THEN 1 END) as last_30_days
       FROM post_impressions pi
       JOIN posts p ON pi.post_id = p.id
       WHERE p.author_id = $1`,
      [userId]
    );

    // Engagement metrics
    const engagement = await getOne(
      `SELECT 
        (SELECT SUM(likes_count) FROM posts WHERE author_id = $1) as total_likes,
        (SELECT SUM(comments_count) FROM posts WHERE author_id = $1) as total_comments,
        (SELECT SUM(shares_count) FROM posts WHERE author_id = $1) as total_shares,
        (SELECT COUNT(*) FROM connections WHERE (requester_id = $1 OR recipient_id = $1) AND status = 'accepted') as connections`
    , [userId]);

    // Post performance (last 10 posts)
    const topPosts = await getAll(
      `SELECT id, content, likes_count, comments_count, shares_count, created_at,
              (likes_count * 2 + comments_count * 3 + shares_count * 5) as engagement_score
       FROM posts WHERE author_id = $1
       ORDER BY engagement_score DESC LIMIT 10`,
      [userId]
    );

    // Profile view sources (top viewers' industries)
    const topViewerIndustries = await getAll(
      `SELECT u.industry, COUNT(*) as count
       FROM profile_views pv
       JOIN users u ON pv.viewer_id = u.id
       WHERE pv.viewed_id = $1 AND u.industry IS NOT NULL
       GROUP BY u.industry
       ORDER BY count DESC LIMIT 5`,
      [userId]
    );

    // Time series data for charts
    const viewsTimeSeries = await getAll(
      `SELECT DATE(created_at) as date, COUNT(*) as views
       FROM profile_views
       WHERE viewed_id = $1 AND created_at > NOW() - INTERVAL '30 days'
       GROUP BY DATE(created_at)
       ORDER BY date`,
      [userId]
    );

    res.json({
      profileViews: {
        total: parseInt(profileViews.total),
        last7Days: parseInt(profileViews.last_7_days),
        last30Days: parseInt(profileViews.last_30_days),
        daysActive: parseInt(profileViews.days)
      },
      postImpressions: {
        total: parseInt(postImpressions.total),
        last7Days: parseInt(postImpressions.last_7_days),
        last30Days: parseInt(postImpressions.last_30_days)
      },
      engagement: {
        totalLikes: parseInt(engagement.total_likes) || 0,
        totalComments: parseInt(engagement.total_comments) || 0,
        totalShares: parseInt(engagement.total_shares) || 0,
        connections: parseInt(engagement.connections) || 0
      },
      topPosts,
      topViewerIndustries,
      viewsTimeSeries
    });
  } catch (error) {
    console.error('Analytics error:', error);
    res.status(500).json({ error: 'Failed to get analytics' });
  }
});

// ============================================================
// TRACK EVENT
// ============================================================
router.post('/track', authenticateToken, async (req, res) => {
  try {
    const { eventType, eventData } = req.body;
    const userId = req.userId;

    await query(
      `INSERT INTO analytics_events (user_id, event_type, event_data, created_at)
       VALUES ($1, $2, $3, NOW())`,
      [userId, eventType, eventData || {}]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Track event error:', error);
    res.status(500).json({ error: 'Failed to track event' });
  }
});

// ============================================================
// GET COMPANY ANALYTICS (Business plan)
// ============================================================
router.get('/company/:id', authenticateToken, async (req, res) => {
  try {
    const companyId = req.params.id;

    // Verify ownership
    const company = await getOne('SELECT * FROM companies WHERE id = $1 AND created_by_id = $2', [companyId, req.userId]);
    if (!company) return res.status(403).json({ error: 'Not authorized' });

    // Company profile views
    const views = await getOne(
      `SELECT COUNT(*) as total FROM profile_views pv
       JOIN users u ON pv.viewed_id = u.id
       WHERE u.company_id = $1`,
      [companyId]
    );

    // Posts performance
    const posts = await getAll(
      `SELECT id, content, likes_count, comments_count, shares_count, created_at
       FROM posts WHERE company_id = $1
       ORDER BY created_at DESC`,
      [companyId]
    );

    // RFQ performance
    const rfqs = await getAll(
      `SELECT r.id, r.title, r.status, 
              (SELECT COUNT(*) FROM quotes WHERE rfq_id = r.id) as quote_count
       FROM rfqs r WHERE r.buyer_company_id = $1
       ORDER BY r.created_at DESC`,
      [companyId]
    );

    res.json({
      profileViews: parseInt(views.total),
      posts,
      rfqs
    });
  } catch (error) {
    console.error('Company analytics error:', error);
    res.status(500).json({ error: 'Failed to get analytics' });
  }
});

module.exports = { router };
