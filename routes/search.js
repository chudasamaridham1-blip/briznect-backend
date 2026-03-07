/**
 * Search Routes
 * Full-text search across users, companies, posts, RFQs
 */

const express = require('express');
const { query, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');

const router = express.Router();

// ============================================================
// GLOBAL SEARCH
// ============================================================
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { q, type, page = 1, limit = 20 } = req.query;
    if (!q || q.length < 2) return res.json({ users: [], companies: [], posts: [], rfqs: [] });

    const offset = (page - 1) * limit;
    const searchTerm = `%${q}%`;

    const results = {};

    // Search users if no type filter or type = 'users'
    if (!type || type === 'users') {
      results.users = await getAll(
        `SELECT u.id, u.first_name, u.last_name, u.title, u.industry, u.location, u.avatar_url,
                c.name as company_name, c.verification_status
         FROM users u
         LEFT JOIN companies c ON u.company_id = c.id
         WHERE u.first_name ILIKE $1 OR u.last_name ILIKE $1 OR u.industry ILIKE $1 OR c.name ILIKE $1
         ORDER BY c.verification_status DESC, u.connections DESC
         LIMIT $2`,
        [searchTerm, limit]
      );
    }

    // Search companies if no type filter or type = 'companies'
    if (!type || type === 'companies') {
      results.companies = await getAll(
        `SELECT id, name, slug, industry, logo_url, verification_status, headquarters, country
         FROM companies
         WHERE name ILIKE $1 OR industry ILIKE $1 OR description ILIKE $1
         ORDER BY verification_status DESC
         LIMIT $2`,
        [searchTerm, limit]
      );
    }

    // Search posts if no type filter or type = 'posts'
    if (!type || type === 'posts') {
      results.posts = await getAll(
        `SELECT p.id, p.content, p.tags, p.created_at, u.first_name, u.last_name
         FROM posts p
         JOIN users u ON p.author_id = u.id
         WHERE p.content ILIKE $1 OR p.tags && ARRAY[$1]
         ORDER BY p.created_at DESC
         LIMIT $2`,
        [searchTerm, limit]
      );
    }

    // Search RFQs if no type filter or type = 'rfqs'
    if (!type || type === 'rfqs') {
      results.rfqs = await getAll(
        `SELECT r.id, r.title, r.category, r.status, r.created_at, u.first_name, u.last_name
         FROM rfqs r
         JOIN users u ON r.buyer_id = u.id
         WHERE r.title ILIKE $1 OR r.description ILIKE $1 OR r.category ILIKE $1
         ORDER BY r.created_at DESC
         LIMIT $2`,
        [searchTerm, limit]
      );
    }

    res.json(results);
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ error: 'Search failed' });
  }
});

// ============================================================
// ADVANCED SEARCH (PostgreSQL full-text search)
// ============================================================
router.post('/advanced', authenticateToken, async (req, res) => {
  try {
    const { query: searchQuery, filters = {}, page = 1, limit = 20 } = req.body;
    const offset = (page - 1) * limit;

    const results = { users: [], companies: [], rfqs: [] };

    // Advanced user search
    if (filters.target === 'users' || !filters.target) {
      let userQuery = `
        SELECT u.id, u.first_name, u.last_name, u.title, u.industry, u.location, u.country, u.avatar_url,
               c.name as company_name, c.verification_status
        FROM users u
        LEFT JOIN companies c ON u.company_id = c.id
        WHERE 1=1
      `;
      const params = [];

      if (searchQuery) {
        params.push(`%${searchQuery}%`);
        userQuery += ` AND (u.first_name ILIKE $${params.length} OR u.last_name ILIKE $${params.length} OR u.industry ILIKE $${params.length})`;
      }
      if (filters.industry) {
        params.push(`%${filters.industry}%`);
        userQuery += ` AND u.industry ILIKE $${params.length}`;
      }
      if (filters.country) {
        params.push(filters.country);
        userQuery += ` AND u.country = $${params.length}`;
      }
      if (filters.companyType) {
        params.push(filters.companyType);
        userQuery += ` AND c.company_type = $${params.length}`;
      }

      userQuery += ` ORDER BY c.verification_status DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
      params.push(limit, offset);
      results.users = await getAll(userQuery, params);
    }

    // Advanced company search
    if (filters.target === 'companies' || !filters.target) {
      let companyQuery = `
        SELECT id, name, slug, industry, company_type, headquarters, country, logo_url, verification_status
        FROM companies WHERE 1=1
      `;
      const params = [];

      if (searchQuery) {
        params.push(`%${searchQuery}%`);
        companyQuery += ` AND (name ILIKE $${params.length} OR industry ILIKE $${params.length})`;
      }
      if (filters.industry) {
        params.push(`%${filters.industry}%`);
        companyQuery += ` AND industry ILIKE $${params.length}`;
      }
      if (filters.country) {
        params.push(filters.country);
        companyQuery += ` AND country = $${params.length}`;
      }
      if (filters.certification) {
        params.push(`%${filters.certification}%`);
        companyQuery += ` AND $${params.length} = ANY(certifications)`;
      }

      companyQuery += ` ORDER BY verification_status DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
      params.push(limit, offset);
      results.companies = await getAll(companyQuery, params);
    }

    // Advanced RFQ search
    if (filters.target === 'rfqs' || !filters.target) {
      let rfqQuery = `
        SELECT r.id, r.title, r.category, r.status, r.quantity, r.target_price, r.delivery_location, r.created_at,
               u.first_name, u.last_name, c.name as company_name
        FROM rfqs r
        JOIN users u ON r.buyer_id = u.id
        LEFT JOIN companies c ON r.buyer_company_id = c.id
        WHERE r.status = 'open'
      `;
      const params = [];

      if (searchQuery) {
        params.push(`%${searchQuery}%`);
        rfqQuery += ` AND (r.title ILIKE $${params.length} OR r.description ILIKE $${params.length})`;
      }
      if (filters.category) {
        params.push(filters.category);
        rfqQuery += ` AND r.category = $${params.length}`;
      }
      if (filters.country) {
        params.push(`%${filters.country}%`);
        rfqQuery += ` AND r.delivery_location ILIKE $${params.length}`;
      }

      rfqQuery += ` ORDER BY r.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
      params.push(limit, offset);
      results.rfqs = await getAll(rfqQuery, params);
    }

    res.json(results);
  } catch (error) {
    console.error('Advanced search error:', error);
    res.status(500).json({ error: 'Search failed' });
  }
});

// ============================================================
// SEARCH SUGGESTIONS
// ============================================================
router.get('/suggestions', async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) return res.json({ suggestions: [] });

    const suggestions = [];

    // Get matching industries
    const industries = await getAll(
      `SELECT DISTINCT industry FROM companies WHERE industry ILIKE $1 LIMIT 5`,
      [`%${q}%`]
    );
    suggestions.push(...industries.map(i => ({ type: 'industry', value: i.industry })));

    // Get matching companies
    const companies = await getAll(
      `SELECT name FROM companies WHERE name ILIKE $1 LIMIT 5`,
      [`%${q}%`]
    );
    suggestions.push(...companies.map(c => ({ type: 'company', value: c.name })));

    res.json({ suggestions });
  } catch (error) {
    console.error('Suggestions error:', error);
    res.status(500).json({ error: 'Failed to get suggestions' });
  }
});

module.exports = { router };
