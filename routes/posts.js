/**
 * Posts Routes
 * Feed posts with engagement tracking and ranking
 */

const express = require('express');
const { body, validationResult } = require('express-validator');
const { query, getOne, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');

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
// GET FEED POSTS (with ranking algorithm)
// ============================================================
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { filter = 'top', page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    const userId = req.userId;

    // Get user's industry for relevance ranking
    const user = await getOne('SELECT industry, company_id FROM users WHERE id = $1', [userId]);

    // Build ranking query based on filter
    let orderBy;
    switch (filter) {
      case 'recent':
        orderBy = 'p.created_at DESC';
        break;
      case 'industry':
        // Prioritize posts from same industry
        orderBy = `
          CASE WHEN p.industry = '${user.industry}' THEN 0 ELSE 1 END,
          (p.likes_count * 2 + p.comments_count * 3 + p.shares_count * 5) DESC,
          p.created_at DESC
        `;
        break;
      case 'top':
      default:
        // Engagement-based ranking with recency boost
        orderBy = `
          (p.likes_count * 2 + p.comments_count * 3 + p.shares_count * 5) * 
          (1 / EXTRACT(EPOCH FROM (NOW() - p.created_at)) / 86400 + 1) DESC
        `;
    }

    const posts = await getAll(
      `SELECT 
        p.id, p.content, p.media_urls, p.tags, p.visibility,
        p.likes_count, p.comments_count, p.shares_count, p.created_at,
        u.id as author_id, u.first_name, u.last_name, u.title, u.avatar_url,
        c.id as company_id, c.name as company_name, c.logo_url, c.verification_status,
        EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = $1) as liked
       FROM posts p
       JOIN users u ON p.author_id = u.id
       LEFT JOIN companies c ON p.company_id = c.id
       WHERE p.visibility = 'public'
       ORDER BY ${orderBy}
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );

    // Track impression
    if (posts.length > 0) {
      const postIds = posts.map(p => p.id).join("','");
      await query(
        `INSERT INTO post_impressions (post_id, viewer_id, created_at)
         SELECT id, $1, NOW() FROM posts WHERE id IN ('${postIds}')`,
        [userId]
      );
    }

    res.json({
      posts: posts.map(p => ({
        id: p.id,
        content: p.content,
        mediaUrls: p.media_urls,
        tags: p.tags,
        likesCount: p.likes_count,
        commentsCount: p.comments_count,
        sharesCount: p.shares_count,
        liked: p.liked,
        createdAt: p.created_at,
        author: {
          id: p.author_id,
          firstName: p.first_name,
          lastName: p.last_name,
          title: p.title,
          avatarUrl: p.avatar_url,
          initials: `${p.first_name[0]}${p.last_name[0]}`
        },
        company: p.company_id ? {
          id: p.company_id,
          name: p.company_name,
          logoUrl: p.logo_url,
          verified: p.verification_status === 'verified'
        } : null
      }))
    });
  } catch (error) {
    console.error('Get posts error:', error);
    res.status(500).json({ error: 'Failed to get posts' });
  }
});

// ============================================================
// CREATE POST
// ============================================================
router.post('/', authenticateToken, [
  body('content').notEmpty().trim(),
], validate, async (req, res) => {
  try {
    const { content, tags, visibility = 'public' } = req.body;
    const userId = req.userId;

    // Get user's company
    const user = await getOne(
      'SELECT company_id FROM users WHERE id = $1',
      [userId]
    );

    const result = await query(
      `INSERT INTO posts (author_id, company_id, content, tags, visibility, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       RETURNING *`,
      [userId, user.company_id, content, tags || null, visibility]
    );

    const post = result.rows[0];

    // Get author details
    const author = await getOne(
      `SELECT u.first_name, u.last_name, u.title, u.avatar_url, c.name as company_name
       FROM users u
       LEFT JOIN companies c ON u.company_id = c.id
       WHERE u.id = $1`,
      [userId]
    );

    res.status(201).json({
      post: {
        id: post.id,
        content: post.content,
        tags: post.tags,
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        liked: false,
        createdAt: post.created_at,
        author: {
          id: userId,
          firstName: author.first_name,
          lastName: author.last_name,
          title: author.title,
          avatarUrl: author.avatar_url,
          initials: `${author.first_name[0]}${author.last_name[0]}`
        },
        company: author.company_name ? { name: author.company_name } : null
      }
    });
  } catch (error) {
    console.error('Create post error:', error);
    res.status(500).json({ error: 'Failed to create post' });
  }
});

// ============================================================
// LIKE POST
// ============================================================
router.post('/:id/like', authenticateToken, async (req, res) => {
  try {
    const postId = req.params.id;
    const userId = req.userId;

    // Check if already liked
    const existingLike = await getOne(
      'SELECT id FROM post_likes WHERE post_id = $1 AND user_id = $2',
      [postId, userId]
    );

    if (existingLike) {
      // Unlike
      await query('DELETE FROM post_likes WHERE id = $1', [existingLike.id]);
      await query('UPDATE posts SET likes_count = likes_count - 1 WHERE id = $1', [postId]);
      res.json({ liked: false });
    } else {
      // Like
      await query(
        'INSERT INTO post_likes (post_id, user_id, created_at) VALUES ($1, $2, NOW())',
        [postId, userId]
      );
      await query('UPDATE posts SET likes_count = likes_count + 1 WHERE id = $1', [postId]);
      res.json({ liked: true });
    }
  } catch (error) {
    console.error('Like post error:', error);
    res.status(500).json({ error: 'Failed to like post' });
  }
});

// ============================================================
// COMMENT ON POST
// ============================================================
router.post('/:id/comment', authenticateToken, [
  body('content').notEmpty().trim(),
], validate, async (req, res) => {
  try {
    const postId = req.params.id;
    const { content } = req.body;
    const userId = req.userId;

    const result = await query(
      `INSERT INTO comments (post_id, author_id, content, created_at)
       VALUES ($1, $2, $3, NOW())
       RETURNING *`,
      [postId, userId, content]
    );

    // Update comment count
    await query('UPDATE posts SET comments_count = comments_count + 1 WHERE id = $1', [postId]);

    const comment = result.rows[0];

    // Get author details
    const author = await getOne(
      'SELECT first_name, last_name, avatar_url FROM users WHERE id = $1',
      [userId]
    );

    res.status(201).json({
      comment: {
        ...comment,
        author: {
          firstName: author.first_name,
          lastName: author.last_name,
          avatarUrl: author.avatar_url,
          initials: `${author.first_name[0]}${author.last_name[0]}`
        }
      }
    });
  } catch (error) {
    console.error('Comment error:', error);
    res.status(500).json({ error: 'Failed to add comment' });
  }
});

// ============================================================
// GET COMMENTS FOR POST
// ============================================================
router.get('/:id/comments', authenticateToken, async (req, res) => {
  try {
    const postId = req.params.id;
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    const comments = await getAll(
      `SELECT c.*, u.first_name, u.last_name, u.avatar_url
       FROM comments c
       JOIN users u ON c.author_id = u.id
       WHERE c.post_id = $1
       ORDER BY c.created_at ASC
       LIMIT $2 OFFSET $3`,
      [postId, limit, offset]
    );

    res.json({
      comments: comments.map(c => ({
        id: c.id,
        content: c.content,
        createdAt: c.created_at,
        author: {
          firstName: c.first_name,
          lastName: c.last_name,
          avatarUrl: c.avatar_url,
          initials: `${c.first_name[0]}${c.last_name[0]}`
        }
      }))
    });
  } catch (error) {
    console.error('Get comments error:', error);
    res.status(500).json({ error: 'Failed to get comments' });
  }
});

// ============================================================
// SHARE POST
// ============================================================
router.post('/:id/share', authenticateToken, async (req, res) => {
  try {
    const postId = req.params.id;
    const userId = req.userId;

    // Get original post
    const originalPost = await getOne(
      `SELECT * FROM posts WHERE id = $1`,
      [postId]
    );

    if (!originalPost) {
      return res.status(404).json({ error: 'Post not found' });
    }

    // Create share as new post
    const shareContent = `${originalPost.content}\n\n[Shared from original post]`;

    const result = await query(
      `INSERT INTO posts (author_id, content, visibility, likes_count, comments_count, shares_count, created_at)
       VALUES ($1, $2, 'public', 0, 0, 0, NOW())
       RETURNING *`,
      [userId, shareContent]
    );

    // Update share count on original
    await query('UPDATE posts SET shares_count = shares_count + 1 WHERE id = $1', [postId]);

    res.status(201).json({ post: result.rows[0] });
  } catch (error) {
    console.error('Share post error:', error);
    res.status(500).json({ error: 'Failed to share post' });
  }
});

// ============================================================
// DELETE POST
// ============================================================
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const postId = req.params.id;
    const userId = req.userId;

    const result = await query(
      'DELETE FROM posts WHERE id = $1 AND author_id = $2 RETURNING id',
      [postId, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Post not found' });
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Delete post error:', error);
    res.status(500).json({ error: 'Failed to delete post' });
  }
});

module.exports = { router };
