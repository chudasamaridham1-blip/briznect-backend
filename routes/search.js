const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

// GET /api/search?q=&type=
router.get('/', authenticate, async (req, res) => {
  const { q, type } = req.query;
  if (!q || q.length < 2) return res.status(400).json({ error: 'Query must be at least 2 characters' });

  const search = `%${q}%`;
  try {
    const results = { users: [], companies: [], posts: [], rfqs: [] };

    if (!type || type === 'users') {
      const r = await db.query(
        `SELECT id, first_name, last_name, title, company, industry, location, type, verified, avatar
         FROM users WHERE LOWER(first_name || ' ' || last_name) LIKE LOWER($1) OR LOWER(company) LIKE LOWER($1) OR LOWER(industry) LIKE LOWER($1)
         LIMIT 10`,
        [search]
      );
      results.users = r.rows.map(u => ({
        ...u,
        name: `${u.first_name} ${u.last_name}`,
        initials: `${u.first_name[0]}${u.last_name[0]}`.toUpperCase()
      }));
    }

    if (!type || type === 'companies') {
      const r = await db.query(
        `SELECT id, name, slug, industry, country, verified FROM companies
         WHERE LOWER(name) LIKE LOWER($1) OR LOWER(industry) LIKE LOWER($1) LIMIT 10`,
        [search]
      );
      results.companies = r.rows;
    }

    if (!type || type === 'posts') {
      const r = await db.query(
        `SELECT p.id, p.content, p.created_at, u.first_name, u.last_name
         FROM posts p JOIN users u ON u.id = p.author_id
         WHERE LOWER(p.content) LIKE LOWER($1) LIMIT 10`,
        [search]
      );
      results.posts = r.rows.map(p => ({
        ...p,
        authorName: `${p.first_name} ${p.last_name}`
      }));
    }

    if (!type || type === 'rfqs') {
      const r = await db.query(
        `SELECT id, title, category, quantity, status, location FROM rfqs
         WHERE LOWER(title) LIKE LOWER($1) OR LOWER(category) LIKE LOWER($1) LIMIT 10`,
        [search]
      );
      results.rfqs = r.rows;
    }

    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Search failed' });
  }
});

module.exports = { router };
