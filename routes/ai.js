const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

function getAnthropicClient() {
  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.startsWith('sk-ant-your')) {
    return null;
  }
  const Anthropic = require('@anthropic-ai/sdk');
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
}

// POST /api/ai/chat
router.post('/chat', authenticate, async (req, res) => {
  const { message } = req.body;
  if (!message) return res.status(400).json({ error: 'Message required' });

  const client = getAnthropicClient();
  if (!client) {
    return res.json({ response: "AI assistant is not configured yet. Please add your Anthropic API key to enable this feature." });
  }

  try {
    const userResult = await db.query(
      'SELECT first_name, last_name, company, industry, title FROM users WHERE id = $1',
      [req.userId]
    );
    const user = userResult.rows[0];

    const response = await client.messages.create({
      model: 'claude-opus-4-6',
      max_tokens: 1024,
      system: `You are a helpful B2B manufacturing business assistant on Briznect, a global manufacturing network platform. 
The user is ${user.first_name} ${user.last_name}, ${user.title || 'a professional'} at ${user.company || 'their company'} in the ${user.industry || 'manufacturing'} industry.
Help them with: finding manufacturing partners, understanding market trends, drafting RFQs, business advice, and networking strategies.
Be concise, professional, and practical.`,
      messages: [{ role: 'user', content: message }]
    });

    res.json({ response: response.content[0].text });
  } catch (err) {
    console.error('AI chat error:', err);
    res.status(500).json({ error: 'AI request failed' });
  }
});

// POST /api/ai/find-partners
router.post('/find-partners', authenticate, async (req, res) => {
  const { industry, location, requirements } = req.body;

  const client = getAnthropicClient();
  if (!client) {
    return res.json({ response: "AI partner matching not configured. Please add your Anthropic API key." });
  }

  try {
    const response = await client.messages.create({
      model: 'claude-opus-4-6',
      max_tokens: 1024,
      system: 'You are a B2B manufacturing partner matching expert. Provide specific, actionable advice on finding manufacturing partners.',
      messages: [{
        role: 'user',
        content: `Find manufacturing partners for: Industry: ${industry}, Location preference: ${location}, Requirements: ${requirements}. Provide 3-5 specific recommendations with criteria to look for.`
      }]
    });
    res.json({ response: response.content[0].text });
  } catch (err) {
    res.status(500).json({ error: 'Partner search failed' });
  }
});

// POST /api/ai/draft-rfq
router.post('/draft-rfq', authenticate, async (req, res) => {
  const { product, quantity, specifications, deadline } = req.body;

  const client = getAnthropicClient();
  if (!client) {
    return res.json({ response: "AI RFQ drafting not configured. Please add your Anthropic API key." });
  }

  try {
    const response = await client.messages.create({
      model: 'claude-opus-4-6',
      max_tokens: 1024,
      system: 'You are a procurement expert. Draft professional, detailed RFQ documents for manufacturing.',
      messages: [{
        role: 'user',
        content: `Draft a professional RFQ for: Product: ${product}, Quantity: ${quantity}, Specifications: ${specifications}, Deadline: ${deadline}. Include all standard RFQ sections.`
      }]
    });
    res.json({ response: response.content[0].text });
  } catch (err) {
    res.status(500).json({ error: 'RFQ drafting failed' });
  }
});

// POST /api/ai/market-insights
router.post('/market-insights', authenticate, async (req, res) => {
  const { industry, region } = req.body;

  const client = getAnthropicClient();
  if (!client) {
    return res.json({ response: "AI market insights not configured. Please add your Anthropic API key." });
  }

  try {
    const response = await client.messages.create({
      model: 'claude-opus-4-6',
      max_tokens: 1024,
      system: 'You are a manufacturing industry analyst. Provide concise, actionable market insights.',
      messages: [{
        role: 'user',
        content: `Provide current market insights for the ${industry} industry in ${region}. Include trends, opportunities, and challenges.`
      }]
    });
    res.json({ response: response.content[0].text });
  } catch (err) {
    res.status(500).json({ error: 'Market insights failed' });
  }
});

module.exports = { router };
