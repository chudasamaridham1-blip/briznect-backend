/**
 * AI Assistant Routes
 * Anthropic Claude API integration for AI-powered features
 */

const express = require('express');
const { body, validationResult } = require('express-validator');
const Anthropic = require('@anthropic-ai/sdk');
const { query, getOne, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');

const router = express.Router();

// Initialize Anthropic client
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY || 'sk-ant-placeholder',
});

// AI assistant system prompt
const SYSTEM_PROMPT = `You are Briznect AI Assistant, an expert B2B manufacturing network advisor. Your role is to help manufacturers, suppliers, and buyers connect, negotiate deals, and grow their businesses.

You can help users with:
1. **Partner Matching** - Find ideal business partners based on industry, capabilities, location
2. **RFQ Drafting** - Create professional Request for Quotation documents
3. **Market Insights** - Provide analysis of manufacturing trends, trade opportunities
4. **Business Advice** - Offer guidance on international trade, certifications, supply chain
5. **Technical Questions** - Answer manufacturing processes, quality standards, compliance

Always be professional, concise, and actionable. Use bullet points for clarity.`;

const AI_TOOLS = {
  partner_match: {
    name: 'find_partners',
    description: 'Find potential business partners based on criteria',
    input_schema: {
      type: 'object',
      properties: {
        industry: { type: 'string', description: 'Target industry' },
        companyType: { type: 'string', description: 'manufacturer, supplier, buyer, distributor' },
        location: { type: 'string', description: 'Country or region' },
        capabilities: { type: 'array', description: 'Required capabilities/tags' }
      },
      required: ['industry']
    }
  },
  rfq_draft: {
    name: 'draft_rfq',
    description: 'Create a professional RFQ document',
    input_schema: {
      type: 'object',
      properties: {
        product: { type: 'string', description: 'Product name or category' },
        quantity: { type: 'string', description: 'Quantity needed' },
        specifications: { type: 'string', description: 'Technical specifications' },
        deliveryLocation: { type: 'string', description: 'Delivery location' },
        deadline: { type: 'string', description: 'Quote deadline' }
      },
      required: ['product']
    }
  },
  company_lookup: {
    name: 'lookup_company',
    description: 'Get information about a company',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Company name' },
        country: { type: 'string', description: 'Company country' }
      },
      required: ['name']
    }
  },
  market_insights: {
    name: 'get_market_insights',
    description: 'Get market insights for an industry',
    input_schema: {
      type: 'object',
      properties: {
        industry: { type: 'string', description: 'Industry to analyze' },
        region: { type: 'string', description: 'Geographic region' }
      },
      required: ['industry']
    }
  }
};

// Validation middleware
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  next();
};

// ============================================================
// CHAT WITH AI ASSISTANT
// ============================================================
router.post('/chat', authenticateToken, [
  body('message').notEmpty().trim(),
  body('conversationId').optional(),
], validate, async (req, res) => {
  try {
    const { message, conversationId } = req.body;
    const userId = req.userId;

    // Get user's subscription tier
    const user = await getOne(
      'SELECT subscription_tier, first_name, industry FROM users WHERE id = $1',
      [userId]
    );

    // Check if user has access to AI (Business plan only)
    if (user.subscription_tier !== 'business') {
      return res.status(403).json({ 
        error: 'AI Assistant is available on Business plan only',
        upgradeUrl: '/subscription'
      });
    }

    // Build conversation context
    let conversationHistory = [];
    if (conversationId) {
      const history = await getAll(
        `SELECT role, content FROM ai_conversations 
         WHERE user_id = $1 AND conversation_id = $2 
         ORDER BY created_at ASC LIMIT 20`,
        [userId, conversationId]
      );
      conversationHistory = history.map(h => ({
        role: h.role,
        content: h.content
      }));
    }

    // Build messages for API
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...conversationHistory,
      { role: 'user', content: message }
    ];

    // Call Anthropic API
    const response = await anthropic.messages.create({
      model: 'claude-3-sonnet-20240229',
      max_tokens: 1024,
      messages
    });

    const aiResponse = response.content[0].text;

    // Save conversation
    const newConversationId = conversationId || `conv_${Date.now()}`;
    
    await query(
      `INSERT INTO ai_conversations (user_id, conversation_id, role, content, created_at)
       VALUES ($1, $2, 'user', $3, NOW()), ($1, $2, 'assistant', $4, NOW())`,
      [userId, newConversationId, message, aiResponse]
    );

    res.json({
      response: aiResponse,
      conversationId: newConversationId
    });
  } catch (error) {
    console.error('AI chat error:', error);
    res.status(500).json({ error: 'Failed to get AI response' });
  }
});

// ============================================================
// AI TOOL: PARTNER MATCHING
// ============================================================
router.post('/find-partners', authenticateToken, [
  body('industry').notEmpty(),
], validate, async (req, res) => {
  try {
    const { industry, companyType, location, capabilities } = req.body;

    // Build query
    let queryText = `
      SELECT u.id, u.first_name, u.last_name, u.title, u.industry, u.location, u.country,
             c.name as company_name, c.logo_url, c.verification_status, c.certifications
      FROM users u
      LEFT JOIN companies c ON u.company_id = c.id
      WHERE u.industry ILIKE $1
    `;
    const params = [`%${industry}%`];
    let paramIndex = 2;

    if (companyType) {
      queryText += ` AND c.company_type = $${paramIndex}`;
      params.push(companyType);
      paramIndex++;
    }

    if (location) {
      queryText += ` AND (u.location ILIKE $${paramIndex} OR u.country ILIKE $${paramIndex})`;
      params.push(`%${location}%`);
      paramIndex++;
    }

    queryText += ` ORDER BY c.verification_status DESC, u.connections DESC LIMIT 20`;

    const partners = await getAll(queryText, params);

    res.json({
      partners: partners.map(p => ({
        id: p.id,
        name: `${p.first_name} ${p.last_name}`,
        title: p.title,
        company: p.company_name,
        industry: p.industry,
        location: p.location,
        country: p.country,
        verified: p.verification_status === 'verified',
        certifications: p.certifications
      }))
    });
  } catch (error) {
    console.error('Find partners error:', error);
    res.status(500).json({ error: 'Failed to find partners' });
  }
});

// ============================================================
// AI TOOL: RFQ DRAFTING
// ============================================================
router.post('/draft-rfq', authenticateToken, [
  body('product').notEmpty(),
], validate, async (req, res) => {
  try {
    const { product, quantity, specifications, deliveryLocation, deadline } = req.body;
    const userId = req.userId;

    // Get user and company info
    const user = await getOne(
      `SELECT u.first_name, u.last_name, c.name as company_name, c.industry
       FROM users u
       LEFT JOIN companies c ON u.company_id = c.id
       WHERE u.id = $1`,
      [userId]
    );

    // Use AI to draft a professional RFQ
    const prompt = `Create a professional Request for Quotation (RFQ) document for the following:

Product: ${product}
Quantity: ${quantity || 'Not specified'}
Specifications: ${specifications || 'Not specified'}
Delivery Location: ${deliveryLocation || 'Not specified'}
Deadline: ${deadline || 'Not specified'}
Buyer Company: ${user.company_name || user.first_name + ' ' + user.last_name}
Buyer Industry: ${user.industry || 'Not specified'}

Format as a clean, professional RFQ with sections:
1. Introduction
2. Product Specifications
3. Quantity & Delivery Requirements
4. Quality Standards Required
5. Terms & Conditions
6. Submission Instructions`;

    const response = await anthropic.messages.create({
      model: 'claude-3-sonnet-20240229',
      max_tokens: 1500,
      messages: [
        { role: 'user', content: prompt }
      ]
    });

    const rfqDraft = response.content[0].text;

    // Save as draft
    const rfqResult = await query(
      `INSERT INTO rfqs (title, description, category, status, buyer_id, created_at)
       VALUES ($1, $2, $3, 'draft', $1, NOW())
       RETURNING id`,
      [`RFQ for ${product}`, rfqDraft, user.industry]
    );

    res.json({
      rfq: {
        id: rfqResult.rows[0].id,
        title: `RFQ for ${product}`,
        content: rfqDraft,
        status: 'draft'
      }
    });
  } catch (error) {
    console.error('Draft RFQ error:', error);
    res.status(500).json({ error: 'Failed to draft RFQ' });
  }
});

// ============================================================
// AI TOOL: MARKET INSIGHTS
// ============================================================
router.post('/market-insights', authenticateToken, [
  body('industry').notEmpty(),
], validate, async (req, res) => {
  try {
    const { industry, region } = req.body;

    // Get AI-powered market insights
    const prompt = `Provide market insights for the ${industry} industry${region ? ` in ${region}` : ''}. 

Include:
1. Current market size and growth rate
2. Key trends and opportunities
3. Major challenges
4. Competitive landscape
5. Trade opportunities (export/import)
6. Recommendations for businesses

Be specific and data-driven. Format in clear sections with bullet points.`;

    const response = await anthropic.messages.create({
      model: 'claude-3-sonnet-20240229',
      max_tokens: 1500,
      messages: [
        { role: 'user', content: prompt }
      ]
    });

    const insights = response.content[0].text;

    // Also get real data from database
    const stats = await getAll(`
      SELECT 
        COUNT(DISTINCT c.id) as company_count,
        COUNT(DISTINCT r.id) as rfq_count,
        c.industry
      FROM companies c
      LEFT JOIN rfqs r ON r.category = c.industry
      WHERE c.industry ILIKE $1
      GROUP BY c.industry
    `, [`%${industry}%`]);

    res.json({
      industry,
      region: region || 'Global',
      insights,
      localData: stats[0] || null
    });
  } catch (error) {
    console.error('Market insights error:', error);
    res.status(500).json({ error: 'Failed to get market insights' });
  }
});

// ============================================================
// AI TOOL: COMPANY ANALYSIS
// ============================================================
router.post('/analyze-company', authenticateToken, [
  body('companyId').notEmpty(),
], validate, async (req, res) => {
  try {
    const { companyId } = req.body;

    const company = await getOne(
      `SELECT c.*, u.first_name, u.last_name, u.title as user_title
       FROM companies c
       LEFT JOIN users u ON c.created_by_id = u.id
       WHERE c.id = $1`,
      [companyId]
    );

    if (!company) {
      return res.status(404).json({ error: 'Company not found' });
    }

    // Get company's recent activity
    const recentPosts = await getAll(
      `SELECT p.content, p.created_at FROM posts p WHERE p.company_id = $1 ORDER BY p.created_at DESC LIMIT 5`,
      [companyId]
    );

    const recentRFQs = await getAll(
      `SELECT r.title, r.status, r.created_at FROM rfqs r WHERE r.buyer_company_id = $1 ORDER BY r.created_at DESC LIMIT 5`,
      [companyId]
    );

    // Use AI to provide analysis
    const prompt = `Analyze this company and provide insights:

Company: ${company.name}
Industry: ${company.industry}
Type: ${company.company_type}
Description: ${company.description || 'Not available'}
Certifications: ${company.certifications?.join(', ') || 'Not available'}
Products: ${company.products?.join(', ') || 'Not available'}

Recent Posts: ${recentPosts.map(p => p.content.substring(0, 200)).join(' | ') || 'None'}
Recent RFQs: ${recentRFQs.map(r => r.title).join(', ') || 'None'}

Provide:
1. Company Overview
2. Strengths & Capabilities
3. Potential Red Flags
4. Partnership Recommendations
5. Trust Score (1-10)`;

    const response = await anthropic.messages.create({
      model: '-sonnet-202claude-340229',
      max_tokens: 1000,
      messages: [
        { role: 'user', content: prompt }
      ]
    });

    const analysis = response.content[0].text;

    res.json({
      company: {
        id: company.id,
        name: company.name,
        industry: company.industry,
        verificationStatus: company.verification_status,
        certifications: company.certifications,
        products: company.products
      },
      analysis
    });
  } catch (error) {
    console.error('Analyze company error:', error);
    res.status(500).json({ error: 'Failed to analyze company' });
  }
});

// ============================================================
// GET CONVERSATION HISTORY
// ============================================================
router.get('/conversations', authenticateToken, async (req, res) => {
  try {
    const conversations = await getAll(
      `SELECT DISTINCT conversation_id, created_at,
       (SELECT content FROM ai_conversations WHERE conversation_id = ac.conversation_id AND role = 'user' ORDER BY created_at ASC LIMIT 1) as preview
       FROM ai_conversations ac
       WHERE ac.user_id = $1
       ORDER BY ac.created_at DESC
       LIMIT 20`,
      [req.userId]
    );

    res.json({ conversations });
  } catch (error) {
    console.error('Get conversations error:', error);
    res.status(500).json({ error: 'Failed to get conversations' });
  }
});

// ============================================================
// GET SPECIFIC CONVERSATION
// ============================================================
router.get('/conversations/:id', authenticateToken, async (req, res) => {
  try {
    const messages = await getAll(
      `SELECT role, content, created_at FROM ai_conversations 
       WHERE user_id = $1 AND conversation_id = $2 
       ORDER BY created_at ASC`,
      [req.userId, req.params.id]
    );

    res.json({ messages });
  } catch (error) {
    console.error('Get conversation error:', error);
    res.status(500).json({ error: 'Failed to get conversation' });
  }
});

module.exports = { router };
