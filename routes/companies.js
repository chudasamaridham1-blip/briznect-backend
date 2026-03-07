/**
 * Companies Routes
 * Company pages with products, certifications, locations
 */

const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { query, getOne, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');

const router = express.Router();

// Configure multer for logo uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/companies'),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${uuidv4()}`)
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// Validation middleware
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  next();
};

// ============================================================
// GET COMPANY PROFILE
// ============================================================
router.get('/:id', async (req, res) => {
  try {
    const companyId = req.params.id;

    const company = await getOne('SELECT * FROM companies WHERE id = $1', [companyId]);
    if (!company) return res.status(404).json({ error: 'Company not found' });

    // Get team members
    const teamMembers = await getAll(
      `SELECT u.id, u.first_name, u.last_name, u.title, u.avatar_url
       FROM users u WHERE u.company_id = $1`,
      [companyId]
    );

    // Get recent posts
    const recentPosts = await getAll(
      `SELECT id, content, created_at FROM posts WHERE company_id = $1 ORDER BY created_at DESC LIMIT 5`,
      [companyId]
    );

    res.json({
      company: {
        ...company,
        locations: await getAll('SELECT * FROM company_locations WHERE company_id = $1', [companyId]),
        teamMembers,
        recentPosts
      }
    });
  } catch (error) {
    console.error('Get company error:', error);
    res.status(500).json({ error: 'Failed to get company' });
  }
});

// ============================================================
// CREATE COMPANY
// ============================================================
router.post('/', authenticateToken, [
  body('name').notEmpty().trim(),
  body('industry').optional().trim(),
  body('description').optional().trim(),
], validate, async (req, res) => {
  try {
    const { name, industry, description, companyType, size, headquarters, country, website, certifications, products, capabilities } = req.body;
    const userId = req.userId;

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now();

    const result = await query(
      `INSERT INTO companies (name, slug, description, industry, company_type, size, headquarters, country, website, certifications, products, capabilities, created_by_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
       RETURNING *`,
      [name, slug, description, industry, companyType, size, headquarters, country, website, certifications || [], products || [], capabilities || [], userId]
    );

    // Link user to company
    await query('UPDATE users SET company_id = $1 WHERE id = $2', [result.rows[0].id, userId]);

    res.status(201).json({ company: result.rows[0] });
  } catch (error) {
    console.error('Create company error:', error);
    res.status(500).json({ error: 'Failed to create company' });
  }
});

// ============================================================
// UPDATE COMPANY
// ============================================================
router.put('/:id', authenticateToken, async (req, res) => {
  try {
    const companyId = req.params.id;
    const { name, description, industry, companyType, size, headquarters, country, website, certifications, products, capabilities } = req.body;
    const userId = req.userId;

    // Verify ownership
    const company = await getOne('SELECT * FROM companies WHERE id = $1 AND created_by_id = $2', [companyId, userId]);
    if (!company) return res.status(403).json({ error: 'Not authorized' });

    await query(
      `UPDATE companies SET 
        name = COALESCE($1, name), description = COALESCE($2, description), industry = COALESCE($3, industry),
        company_type = COALESCE($4, company_type), size = COALESCE($5, size), headquarters = COALESCE($6, headquarters),
        country = COALESCE($7, country), website = COALESCE($8, website), certifications = COALESCE($9, certifications),
        products = COALESCE($10, products), capabilities = COALESCE($11, capabilities), updated_at = NOW()
       WHERE id = $12`,
      [name, description, industry, companyType, size, headquarters, country, website, certifications, products, capabilities, companyId]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Update company error:', error);
    res.status(500).json({ error: 'Failed to update company' });
  }
});

// ============================================================
// UPLOAD COMPANY LOGO
// ============================================================
router.post('/:id/logo', authenticateToken, upload.single('logo'), async (req, res) => {
  try {
    const companyId = req.params.id;
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const logoUrl = `/uploads/companies/${req.file.filename}`;
    await query('UPDATE companies SET logo_url = $1, updated_at = NOW() WHERE id = $2', [logoUrl, companyId]);

    res.json({ logoUrl });
  } catch (error) {
    console.error('Upload logo error:', error);
    res.status(500).json({ error: 'Failed to upload logo' });
  }
});

// ============================================================
// ADD COMPANY LOCATION
// ============================================================
router.post('/:id/locations', authenticateToken, [
  body('address').notEmpty(),
  body('city').notEmpty(),
  body('country').notEmpty(),
], validate, async (req, res) => {
  try {
    const companyId = req.params.id;
    const { address, city, state, country, postalCode, latitude, longitude, isPrimary } = req.body;

    const result = await query(
      `INSERT INTO company_locations (company_id, address, city, state, country, postal_code, latitude, longitude, is_primary, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       RETURNING *`,
      [companyId, address, city, state, country, postalCode, latitude, longitude, isPrimary || false]
    );

    res.status(201).json({ location: result.rows[0] });
  } catch (error) {
    console.error('Add location error:', error);
    res.status(500).json({ error: 'Failed to add location' });
  }
});

// ============================================================
// GET COMPANIES BY INDUSTRY
// ============================================================
router.get('/', async (req, res) => {
  try {
    const { industry, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    let queryText = 'SELECT * FROM companies WHERE 1=1';
    const params = [];

    if (industry) {
      params.push(`%${industry}%`);
      queryText += ` AND industry ILIKE $${params.length}`;
    }

    queryText += ' ORDER BY verification_status DESC, created_at DESC LIMIT $' + (params.length + 1) + ' OFFSET $' + (params.length + 2);
    params.push(limit, offset);

    const companies = await getAll(queryText, params);
    res.json({ companies });
  } catch (error) {
    console.error('Get companies error:', error);
    res.status(500).json({ error: 'Failed to get companies' });
  }
});

module.exports = { router };
