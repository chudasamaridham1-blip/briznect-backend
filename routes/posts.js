const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

// GET /api/posts
router.get('/', authenticate, async (req, res) => {
  const { filter = 'top', page = 1 } = req.query;
  const limit = 20;
  const offset = (page - 1) * limit;
  const order = filter === 'recent' ? 'p.created_at DESC' : 'p.likes_count DESC, p.created_at DESC';
  try {
    const result = await db.query(
      `SELECT p.id, p.content, p.tags, p.likes_count, p.comments_count, p.shares_count, p.created_at,
        u.id as author_id, u.first_name, u.last_name, u.title, u.company, u.avatar,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) as liked
       FROM posts p
       JOIN users u ON u.id = p.author_id
       ORDER BY ${order}
       LIMIT $2 OFFSET $3`,
      [req.userId, limit, offset]
    );
    const posts = result.rows.map(p => ({
      ...p,
      authorName: `${p.first_name} ${p.last_name}`,
      authorTitle: `${p.title || ''} · ${p.company || ''}`,
      authorInitials: `${p.first_name[0]}${p.last_name[0]}`.toUpperCase(),
      time: new Date(p.created_at).toLocaleDateString()
    }));
    res.json({ posts });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to get posts' });
  }
});

// POST /api/posts
router.post('/', authenticate, async (req, res) => {
  const { content, tags } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: 'Content is required' });
  try {
    const result = await db.query(
      `INSERT INTO posts (author_id, content, tags) VALUES ($1, $2, $3)
       RETURNING id, content, tags, likes_count, comments_count, shares_count, created_at`,
      [req.userId, content.trim(), tags || []]
    );
    const post = result.rows[0];

    // Track analytics
    await db.query(
      `INSERT INTO analytics_events (user_id, event_type, target_id, target_type) VALUES ($1, 'post_created', $2, 'post')`,
      [req.userId, post.id]
    );

    res.status(201).json({ post, message: 'Post created!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create post' });
  }
});

// POST /api/posts/:id/like
router.post('/:id/like', authenticate, async (req, res) => {
  const postId = req.params.id;
  try {
    const existing = await db.query('SELECT id FROM post_likes WHERE post_id = $1 AND user_id = $2', [postId, req.userId]);
    if (existing.rows.length > 0) {
      await db.query('DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2', [postId, req.userId]);
      await db.query('UPDATE posts SET likes_count = GREATEST(0, likes_count - 1) WHERE id = $1', [postId]);
      return res.json({ liked: false });
    }
    await db.query('INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2)', [postId, req.userId]);
    await db.query('UPDATE posts SET likes_count = likes_count + 1 WHERE id = $1', [postId]);
    res.json({ liked: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to like post' });
  }
});

module.exports = { router };
