const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

// GET /api/rfq/my/list  — must be before /:id
router.get('/my/list', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT r.*, 
        (SELECT COUNT(*) FROM rfq_quotes q WHERE q.rfq_id = r.id) as quote_count
       FROM rfqs r WHERE r.buyer_id = $1 ORDER BY r.created_at DESC`,
      [req.userId]
    );
    res.json({ rfqs: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get your RFQs' });
  }
});

// GET /api/rfq
router.get('/', authenticate, async (req, res) => {
  const { status, category, page = 1 } = req.query;
  const limit = 20;
  const offset = (page - 1) * limit;
  try {
    const params = [];
    let where = [];
    if (status) { params.push(status); where.push(`r.status = $${params.length}`); }
    if (category) { params.push(category); where.push(`r.category = $${params.length}`); }
    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    params.push(limit, offset);

    const result = await db.query(
      `SELECT r.*, u.first_name, u.last_name, u.company,
        (SELECT COUNT(*) FROM rfq_quotes q WHERE q.rfq_id = r.id) as quote_count
       FROM rfqs r JOIN users u ON u.id = r.buyer_id
       ${whereClause}
       ORDER BY r.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    const rfqs = result.rows.map(r => ({
      ...r,
      company: r.company || `${r.first_name} ${r.last_name}`,
      posted: new Date(r.created_at).toLocaleDateString()
    }));
    res.json({ rfqs });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to get RFQs' });
  }
});

// POST /api/rfq
router.post('/', authenticate, async (req, res) => {
  const { title, description, category, quantity, budget, currency, deadline, location } = req.body;
  if (!title) return res.status(400).json({ error: 'Title is required' });
  try {
    const result = await db.query(
      `INSERT INTO rfqs (buyer_id, title, description, category, quantity, budget, currency, deadline, location)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.userId, title, description || null, category || null, quantity || null, budget || null, currency || 'USD', deadline || null, location || null]
    );
    res.status(201).json({ rfq: result.rows[0], message: 'RFQ posted successfully!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create RFQ' });
  }
});

// POST /api/rfq/:id/quote
router.post('/:id/quote', authenticate, async (req, res) => {
  const { price, currency, lead_time, notes } = req.body;
  try {
    const rfq = await db.query('SELECT buyer_id FROM rfqs WHERE id = $1', [req.params.id]);
    if (rfq.rows.length === 0) return res.status(404).json({ error: 'RFQ not found' });

    const result = await db.query(
      `INSERT INTO rfq_quotes (rfq_id, supplier_id, price, currency, lead_time, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.params.id, req.userId, price || null, currency || 'USD', lead_time || null, notes || null]
    );

    // Notify buyer
    await db.query(
      `INSERT INTO notifications (user_id, type, title, message) VALUES ($1, 'quote', 'New quote received', 'A supplier submitted a quote for your RFQ')`,
      [rfq.rows[0].buyer_id]
    );

    res.status(201).json({ quote: result.rows[0], message: 'Quote submitted!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to submit quote' });
  }
});

// GET /api/rfq/:id
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT r.*, u.first_name, u.last_name, u.company FROM rfqs r JOIN users u ON u.id = r.buyer_id WHERE r.id = $1`,
      [req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'RFQ not found' });

    const quotes = await db.query(
      `SELECT q.*, u.first_name, u.last_name, u.company FROM rfq_quotes q JOIN users u ON u.id = q.supplier_id WHERE q.rfq_id = $1`,
      [req.params.id]
    );
    res.json({ rfq: result.rows[0], quotes: quotes.rows });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get RFQ' });
  }
});

module.exports = { router };
