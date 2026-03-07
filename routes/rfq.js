/**
 * RFQ (Request for Quotation) Routes
 * RFQ management, quotes, deals workflow
 */

const express = require('express');
const { body, validationResult } = require('express-validator');
const { query, getOne, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');
const { sendNewQuoteEmail } = require('../services/email');

const router = express.Router();

const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  next();
};

// ============================================================
// GET RFQS
// ============================================================
router.get('/', async (req, res) => {
  try {
    const { status, category, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    let queryText = `SELECT r.*, u.first_name, u.last_name, c.name as company_name, c.logo_url
                     FROM rfqs r
                     JOIN users u ON r.buyer_id = u.id
                     LEFT JOIN companies c ON r.buyer_company_id = c.id
                     WHERE 1=1`;
    const params = [];

    if (status) {
      params.push(status);
      queryText += ` AND r.status = $${params.length}`;
    }
    if (category) {
      params.push(`%${category}%`);
      queryText += ` AND r.category ILIKE $${params.length}`;
    }

    queryText += ` ORDER BY r.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const rfqs = await getAll(queryText, params);
    res.json({ rfqs: rfqs.map(r => ({ ...r, quoteCount: 0 })) });
  } catch (error) {
    console.error('Get RFQs error:', error);
    res.status(500).json({ error: 'Failed to get RFQs' });
  }
});

// ============================================================
// GET SINGLE RFQ
// ============================================================
router.get('/:id', async (req, res) => {
  try {
    const rfqId = req.params.id;
    const rfq = await getOne(
      `SELECT r.*, u.first_name, u.last_name, u.industry as buyer_industry, c.name as company_name, c.logo_url, c.verification_status
       FROM rfqs r
       JOIN users u ON r.buyer_id = u.id
       LEFT JOIN companies c ON r.buyer_company_id = c.id
       WHERE r.id = $1`,
      [rfqId]
    );

    if (!rfq) return res.status(404).json({ error: 'RFQ not found' });

    const quotes = await getAll(
      `SELECT q.*, u.first_name, u.last_name, c.name as company_name
       FROM quotes q
       JOIN users u ON q.seller_id = u.id
       LEFT JOIN companies c ON q.seller_company_id = c.id
       WHERE q.rfq_id = $1
       ORDER BY q.created_at DESC`,
      [rfqId]
    );

    res.json({ rfq, quotes });
  } catch (error) {
    console.error('Get RFQ error:', error);
    res.status(500).json({ error: 'Failed to get RFQ' });
  }
});

// ============================================================
// CREATE RFQ
// ============================================================
router.post('/', authenticateToken, [
  body('title').notEmpty().trim(),
  body('description').notEmpty().trim(),
], validate, async (req, res) => {
  try {
    const { title, description, category, quantity, unit, targetPrice, deliveryLocation, deliveryDate, specifications } = req.body;
    const userId = req.userId;

    const user = await getOne('SELECT company_id FROM users WHERE id = $1', [userId]);

    const result = await query(
      `INSERT INTO rfqs (title, description, category, quantity, unit, target_price, delivery_location, delivery_date, buyer_id, buyer_company_id, specifications, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW() + INTERVAL '30 days')
       RETURNING *`,
      [title, description, category, quantity, unit, targetPrice, deliveryLocation, deliveryDate, userId, user.company_id, specifications]
    );

    res.status(201).json({ rfq: result.rows[0] });
  } catch (error) {
    console.error('Create RFQ error:', error);
    res.status(500).json({ error: 'Failed to create RFQ' });
  }
});

// ============================================================
// SUBMIT QUOTE
// ============================================================
router.post('/:id/quote', authenticateToken, [
  body('price').isNumeric(),
  body('deliveryTime').notEmpty(),
], validate, async (req, res) => {
  try {
    const rfqId = req.params.id;
    const { price, currency = 'USD', deliveryTime, terms } = req.body;
    const userId = req.userId;

    const user = await getOne('SELECT company_id FROM users WHERE id = $1', [userId]);

    const result = await query(
      `INSERT INTO quotes (rfq_id, seller_id, seller_company_id, price, currency, delivery_time, terms, status, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', NOW(), NOW() + INTERVAL '7 days')
       RETURNING *`,
      [rfqId, userId, user.company_id, price, currency, deliveryTime, terms]
    );

    // Notify RFQ owner
    const rfq = await getOne('SELECT buyer_id, title FROM rfqs WHERE id = $1', [rfqId]);
    const seller = await getOne('SELECT first_name, last_name FROM users WHERE id = $1', [userId]);
    const sellerCompany = await getOne('SELECT name FROM companies WHERE id = $1', [user.company_id]);

    await query(
      `INSERT INTO notifications (user_id, type, title, message, data, created_at)
       VALUES ($1, 'new_quote', 'New Quote Received', $2, $3, NOW())`,
      [rfq.buyer_id, `${sellerCompany?.name || seller.first_name} submitted a quote for "${rfq.title}"`, JSON.stringify({ rfqId, quoteId: result.rows[0].id })]
    );

    const buyer = await getOne('SELECT email, first_name FROM users WHERE id = $1', [rfq.buyer_id]);
    sendNewQuoteEmail(buyer.email, buyer.first_name, rfq.title, sellerCompany?.name || `${seller.first_name} ${seller.last_name}`).catch(console.error);

    res.status(201).json({ quote: result.rows[0] });
  } catch (error) {
    console.error('Submit quote error:', error);
    res.status(500).json({ error: 'Failed to submit quote' });
  }
});

// ============================================================
// ACCEPT QUOTE / CREATE DEAL
// ============================================================
router.post('/quotes/:quoteId/accept', authenticateToken, async (req, res) => {
  try {
    const quoteId = req.params.quoteId;
    const userId = req.userId;

    const quote = await getOne('SELECT * FROM quotes WHERE id = $1', [quoteId]);
    if (!quote) return res.status(404).json({ error: 'Quote not found' });

    const rfq = await getOne('SELECT * FROM rfqs WHERE id = $1', [quote.rfq_id]);

    // Update quote status
    await query('UPDATE quotes SET status = $1 WHERE id = $2', ['accepted', quoteId]);

    // Decline other quotes
    await query('UPDATE quotes SET status = $3 WHERE rfq_id = $1 AND id != $2', [quote.rfq_id, quoteId, 'declined']);

    // Update RFQ status
    await query('UPDATE rfqs SET status = $3 WHERE id = $1', [quote.rfq_id, 'quoted']);

    // Create deal
    const deal = await query(
      `INSERT INTO deals (rfq_id, buyer_id, seller_id, buyer_company_id, seller_company_id, quote_id, status, value, currency, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'negotiating', $7, $8, NOW())
       RETURNING *`,
      [quote.rfq_id, rfq.buyer_id, quote.seller_id, rfq.buyer_company_id, quote.seller_company_id, quoteId, quote.price, quote.currency]
    );

    res.json({ deal: deal.rows[0] });
  } catch (error) {
    console.error('Accept quote error:', error);
    res.status(500).json({ error: 'Failed to accept quote' });
  }
});

// ============================================================
// GET MY RFQS (as buyer or seller)
// ============================================================
router.get('/my/list', authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;

    const asBuyer = await getAll('SELECT * FROM rfqs WHERE buyer_id = $1 ORDER BY created_at DESC', [userId]);
    const asSeller = await getAll(
      `SELECT r.*, q.price, q.status as quote_status FROM rfqs r
       JOIN quotes q ON q.rfq_id = r.id
       WHERE q.seller_id = $1
       ORDER BY q.created_at DESC`,
      [userId]
    );

    res.json({ asBuyer, asSeller });
  } catch (error) {
    console.error('Get my RFQs error:', error);
    res.status(500).json({ error: 'Failed to get RFQs' });
  }
});

module.exports = { router };
