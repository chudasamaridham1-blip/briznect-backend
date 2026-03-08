const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: 0,
    features: ['Basic profile', '50 connections', '5 RFQs/month', 'Basic search']
  },
  {
    id: 'starter',
    name: 'Starter',
    price: 49,
    priceId: process.env.STRIPE_STARTER_PRICE_ID,
    features: ['Enhanced profile', 'Unlimited connections', 'Unlimited RFQs', 'Basic analytics', 'Priority listing']
  },
  {
    id: 'business',
    name: 'Business',
    price: 149,
    priceId: process.env.STRIPE_BUSINESS_PRICE_ID,
    features: ['Verified badge', 'AI Assistant', 'Advanced analytics', 'Priority support', 'API access', 'Featured in search']
  }
];

// GET /api/payments/plans
router.get('/plans', authenticate, async (req, res) => {
  res.json({ plans: PLANS });
});

// GET /api/payments/subscription
router.get('/subscription', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT subscription_plan, subscription_status, stripe_customer_id FROM users WHERE id = $1',
      [req.userId]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Failed to get subscription' });
  }
});

// POST /api/payments/create-checkout-session
router.post('/create-checkout-session', authenticate, async (req, res) => {
  const { plan } = req.body;
  const planData = PLANS.find(p => p.id === plan);
  if (!planData || planData.price === 0) return res.status(400).json({ error: 'Invalid plan' });

  if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.startsWith('sk_test_your')) {
    return res.status(503).json({ error: 'Payment processing not configured yet. Please add your Stripe key.' });
  }

  try {
    const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
    const userResult = await db.query('SELECT email, stripe_customer_id FROM users WHERE id = $1', [req.userId]);
    const user = userResult.rows[0];

    let customerId = user.stripe_customer_id;
    if (!customerId) {
      const customer = await stripe.customers.create({ email: user.email, metadata: { userId: req.userId } });
      customerId = customer.id;
      await db.query('UPDATE users SET stripe_customer_id = $1 WHERE id = $2', [customerId, req.userId]);
    }

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [{ price: planData.priceId, quantity: 1 }],
      success_url: `${process.env.CLIENT_URL}?payment=success&plan=${plan}`,
      cancel_url: `${process.env.CLIENT_URL}?payment=cancelled`,
      metadata: { userId: req.userId, plan }
    });

    res.json({ url: session.url });
  } catch (err) {
    console.error('Stripe error:', err);
    res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

module.exports = { router };
