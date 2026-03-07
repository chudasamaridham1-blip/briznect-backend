/**
 * Payment Routes
 * Stripe integration for subscriptions
 */

const express = require('express');
const { body, validationResult } = require('express-validator');
const Stripe = require('stripe');
const { query, getOne, getAll } = require('../config/database');
const { authenticateToken } = require('./auth');
const { sendSubscriptionConfirmation } = require('../services/email');

const router = express.Router();

// Initialize Stripe
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_placeholder', {
  apiVersion: '2023-10-16',
});

// Subscription plans configuration
const PLANS = {
  free: {
    name: 'Free',
    price: 0,
    priceId: null,
    features: [
      'Basic profile',
      'Connect with 50 businesses',
      'Post 5 RFQs per month',
      'Standard support'
    ]
  },
  starter: {
    name: 'Starter',
    price: 49,
    priceId: process.env.STRIPE_STARTER_PRICE_ID || 'price_starter',
    features: [
      'Enhanced profile',
      'Unlimited connections',
      'Unlimited RFQs',
      'Basic analytics',
      'Email support'
    ]
  },
  business: {
    name: 'Business',
    price: 149,
    priceId: process.env.STRIPE_BUSINESS_PRICE_ID || 'price_business',
    features: [
      'Verified badge',
      'AI assistant access',
      'Advanced analytics',
      'Priority support',
      'Company page',
      'API access'
    ]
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
// GET AVAILABLE PLANS
// ============================================================
router.get('/plans', (req, res) => {
  res.json({
    plans: Object.entries(PLANS).map(([key, plan]) => ({
      id: key,
      ...plan,
      priceId: plan.priceId || null
    }))
  });
});

// ============================================================
// GET CURRENT SUBSCRIPTION
// ============================================================
router.get('/subscription', authenticateToken, async (req, res) => {
  try {
    const subscription = await getOne(
      `SELECT s.*, u.first_name, u.email, u.subscription_tier
       FROM subscriptions s
       JOIN users u ON s.user_id = u.id
       WHERE s.user_id = $1
       ORDER BY s.created_at DESC
       LIMIT 1`,
      [req.userId]
    );

    if (!subscription) {
      return res.json({
        plan: 'free',
        status: 'active',
        features: PLANS.free.features
      });
    }

    res.json({
      id: subscription.id,
      plan: subscription.stripe_price_id ? 
        Object.entries(PLANS).find(([k, p]) => p.priceId === subscription.stripe_price_id)?.[0] || 'starter' : 'free',
      status: subscription.status,
      currentPeriodStart: subscription.current_period_start,
      currentPeriodEnd: subscription.current_period_end,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      features: PLANS[subscription.subscription_tier]?.features || PLANS.free.features
    });
  } catch (error) {
    console.error('Get subscription error:', error);
    res.status(500).json({ error: 'Failed to get subscription' });
  }
});

// ============================================================
// CREATE CHECKOUT SESSION
// ============================================================
router.post('/create-checkout-session', authenticateToken, [
  body('plan').isIn(['starter', 'business']),
], validate, async (req, res) => {
  try {
    const { plan } = req.body;
    const planConfig = PLANS[plan];

    if (!planConfig || !planConfig.priceId) {
      return res.status(400).json({ error: 'Invalid plan' });
    }

    // Get or create Stripe customer
    let user = await getOne(
      'SELECT email, first_name, stripe_customer_id FROM users WHERE id = $1',
      [req.userId]
    );

    let customerId = user.stripe_customer_id;

    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        metadata: {
          userId: req.userId
        }
      });
      customerId = customer.id;
      await query(
        'UPDATE users SET stripe_customer_id = $1 WHERE id = $2',
        [customerId, req.userId]
      );
    }

    // Create checkout session
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      payment_method_types: ['card'],
      line_items: [
        {
          price: planConfig.priceId,
          quantity: 1,
        },
      ],
      mode: 'subscription',
      success_url: `${process.env.CLIENT_URL || 'http://localhost:3000'}/subscription/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.CLIENT_URL || 'http://localhost:3000'}/subscription/cancel`,
      metadata: {
        userId: req.userId,
        plan
      }
    });

    res.json({ sessionId: session.id, url: session.url });
  } catch (error) {
    console.error('Create checkout session error:', error);
    res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

// ============================================================
// CREATE PORTAL SESSION (Manage billing)
// ============================================================
router.post('/create-portal-session', authenticateToken, async (req, res) => {
  try {
    const user = await getOne(
      'SELECT stripe_customer_id FROM users WHERE id = $1',
      [req.userId]
    );

    if (!user.stripe_customer_id) {
      return res.status(400).json({ error: 'No active subscription' });
    }

    const session = await stripe.billingPortal.sessions.create({
      customer: user.stripe_customer_id,
      return_url: `${process.env.CLIENT_URL || 'http://localhost:3000'}/settings/billing`
    });

    res.json({ url: session.url });
  } catch (error) {
    console.error('Create portal session error:', error);
    res.status(500).json({ error: 'Failed to create portal session' });
  }
});

// ============================================================
// STRIPE WEBHOOK
// ============================================================
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET || 'whsec_placeholder'
    );
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const { userId, plan } = session.metadata;
        
        // Update user subscription
        await query(
          'UPDATE users SET subscription_tier = $1 WHERE id = $2',
          [plan, userId]
        );

        // Create subscription record
        await query(
          `INSERT INTO subscriptions (user_id, stripe_subscription_id, stripe_price_id, status, current_period_start, current_period_end, created_at)
           VALUES ($1, $2, $3, 'active', NOW(), NOW() + INTERVAL '30 days', NOW())`,
          [userId, session.subscription, PLANS[plan].priceId]
        );

        // Send confirmation email
        const user = await getOne('SELECT email, first_name FROM users WHERE id = $1', [userId]);
        if (user) {
          sendSubscriptionConfirmation(user.email, user.first_name, PLANS[plan].name).catch(console.error);
        }
        break;
      }

      case 'customer.subscription.updated': {
        const subscription = event.data.object;
        const customerId = subscription.customer;

        const user = await getOne(
          'SELECT id, first_name FROM users WHERE stripe_customer_id = $1',
          [customerId]
        );

        if (user) {
          const plan = Object.entries(PLANS).find(([k, p]) => p.priceId === subscription.items.data[0]?.price.id)?.[0] || 'free';
          
          await query(
            `UPDATE subscriptions 
             SET status = $1, current_period_start = $2, current_period_end = $3, cancel_at_period_end = $4
             WHERE stripe_subscription_id = $5`,
            [
              subscription.status,
              new Date(subscription.current_period_start * 1000),
              new Date(subscription.current_period_end * 1000),
              subscription.cancel_at_period_end,
              subscription.id
            ]
          );

          await query(
            'UPDATE users SET subscription_tier = $1 WHERE id = $2',
            [plan, user.id]
          );
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object;
        
        await query(
          `UPDATE subscriptions SET status = 'canceled' WHERE stripe_subscription_id = $1`,
          [subscription.id]
        );

        const user = await getOne(
          'SELECT id FROM users WHERE stripe_customer_id = $1',
          [subscription.customer]
        );

        if (user) {
          await query(
            'UPDATE users SET subscription_tier = $free WHERE id = $1',
            [user.id]
          );
        }
        break;
      }

      case 'invoice.payment_succeeded': {
        const invoice = event.data.object;
        
        // Create invoice record
        await query(
          `INSERT INTO invoices (user_id, stripe_invoice_id, amount, currency, status, paid_at, invoice_pdf_url, created_at)
           VALUES ($1, $2, $3, $4, 'paid', NOW(), $5, NOW())`,
          [
            invoice.customer,
            invoice.id,
            invoice.amount_paid / 100,
            invoice.currency,
            invoice.invoice_pdf
          ]
        );
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        
        await query(
          `UPDATE invoices SET status = 'failed' WHERE stripe_invoice_id = $1`,
          [invoice.id]
        );
        break;
      }
    }

    res.json({ received: true });
  } catch (error) {
    console.error('Webhook processing error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// ============================================================
// GET INVOICE HISTORY
// ============================================================
router.get('/invoices', authenticateToken, async (req, res) => {
  try {
    const user = await getOne(
      'SELECT stripe_customer_id FROM users WHERE id = $1',
      [req.userId]
    );

    if (!user.stripe_customer_id) {
      return res.json({ invoices: [] });
    }

    const invoices = await getAll(
      `SELECT * FROM invoices WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.userId]
    );

    res.json({ invoices });
  } catch (error) {
    console.error('Get invoices error:', error);
    res.status(500).json({ error: 'Failed to get invoices' });
  }
});

module.exports = { router, stripe };
