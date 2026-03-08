const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

// GET /api/companies
router.get('/', authenticate, async (req, res) => {
  const { industry, page = 1 } = req.query;
  const limit = 20;
  const offset = (page - 1) * limit;
  try {
    let query = `SELECT c.*, u.first_name, u.last_name FROM companies c JOIN users u ON u.id = c.owner_id`;
    const params = [];
    if (industry) {
      params.push(industry);
      query += ` WHERE c.industry = $${params.length}`;
    }
    query += ` ORDER BY c.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);
    const result = await db.query(query, params);
    res.json({ companies: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to get companies' });
  }
});

// POST /api/companies
router.post('/', authenticate, async (req, res) => {
  const { name, industry, description, website, email, phone, address, city, country, employees, certifications } = req.body;
  if (!name) return res.status(400).json({ error: 'Company name required' });
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now();
  try {
    const result = await db.query(
      `INSERT INTO companies (owner_id, name, slug, industry, description, website, email, phone, address, city, country, employees, certifications)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [req.userId, name, slug, industry || null, description || null, website || null, email || null, phone || null, address || null, city || null, country || null, employees || null, certifications || []]
    );
    res.status(201).json({ company: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create company' });
  }
});

// GET /api/companies/:id
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT c.*, u.first_name, u.last_name, u.email as owner_email FROM companies c JOIN users u ON u.id = c.owner_id WHERE c.id = $1 OR c.slug = $1`,
      [req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Company not found' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Failed to get company' });
  }
});

module.exports = { router };
