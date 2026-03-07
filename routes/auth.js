/**
 * Authentication Routes
 * JWT-based authentication with bcrypt password hashing
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { query, getOne, getAll, transaction } = require('../config/database');
const { sendVerificationEmail, sendWelcomeEmail, sendPasswordResetEmail } = require('../services/email');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'briznect-secret-key-change-in-production';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

// Validation middleware
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  next();
};

// Generate JWT token
const generateToken = (userId, email) => {
  return jwt.sign(
    { userId, email },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
};

// ============================================================
// REGISTER
// ============================================================
router.post('/register', [
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  body('firstName').trim().notEmpty().escape(),
  body('lastName').trim().notEmpty().escape(),
  body('company').optional().trim(),
  body('title').optional().trim(),
  body('industry').optional().trim(),
  body('location').optional().trim(),
  body('country').optional().trim(),
], validate, async (req, res) => {
  try {
    const { email, password, firstName, lastName, company, title, industry, location, country } = req.body;

    // Check if user already exists
    const existingUser = await getOne('SELECT id FROM users WHERE email = $1', [email]);
    if (existingUser) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    // Hash password
    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // Generate verification token
    const verificationToken = uuidv4();
    const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    // Create user in transaction
    const result = await transaction(async (client) => {
      // Create company if provided
      let companyId = null;
      if (company) {
        const slug = company.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const companyResult = await client.query(
          `INSERT INTO companies (name, slug, industry, headquarters, country, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())
           RETURNING id`,
          [company, slug, industry, location, country]
        );
        companyId = companyResult.rows[0].id;
      }

      // Create user
      const userResult = await client.query(
        `INSERT INTO users (email, password_hash, first_name, last_name, title, company_id, industry, location, country, verification_token, verification_expires, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
         RETURNING id, email, first_name, last_name, title, industry, location, country, subscription_tier, created_at`,
        [email, passwordHash, firstName, lastName, title, companyId, industry, location, country, verificationToken, verificationExpires]
      );

      return userResult.rows[0];
    });

    // Send verification email (async, don't wait)
    sendVerificationEmail(email, verificationToken).catch(console.error);
    sendWelcomeEmail(email, firstName).catch(console.error);

    // Generate token
    const token = generateToken(result.id, result.email);

    res.status(201).json({
      message: 'Registration successful. Please verify your email.',
      token,
      user: {
        id: result.id,
        email: result.email,
        firstName: result.first_name,
        lastName: result.last_name,
        title: result.title,
        industry: result.industry,
        location: result.location,
        country: result.country,
        subscriptionTier: result.subscription_tier,
        onboardingCompleted: false
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Registration failed' });
  }
});

// ============================================================
// LOGIN
// ============================================================
router.post('/login', [
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty(),
], validate, async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find user with password hash
    const user = await getOne(
      `SELECT id, email, password_hash, first_name, last_name, title, company_id, industry, location, country, bio, avatar_url, phone, linkedin_url, skills, subscription_tier, email_verified, onboarding_completed, onboarding_step, last_login
       FROM users WHERE email = $1`,
      [email]
    );

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password_hash);
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Update last login
    await query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);

    // Generate token
    const token = generateToken(user.id, user.email);

    // Get company info if exists
    let company = null;
    if (user.company_id) {
      company = await getOne(
        'SELECT id, name, slug, logo_url, verification_status FROM companies WHERE id = $1',
        [user.company_id]
      );
    }

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        title: user.title,
        company,
        industry: user.industry,
        location: user.location,
        country: user.country,
        bio: user.bio,
        avatarUrl: user.avatar_url,
        phone: user.phone,
        linkedinUrl: user.linkedin_url,
        skills: user.skills,
        subscriptionTier: user.subscription_tier,
        emailVerified: user.email_verified,
        onboardingCompleted: user.onboarding_completed,
        onboardingStep: user.onboarding_step
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

// ============================================================
// VERIFY EMAIL
// ============================================================
router.post('/verify-email', [
  body('token').notEmpty(),
], validate, async (req, res) => {
  try {
    const { token } = req.body;

    const user = await getOne(
      'SELECT id, email, verification_token, verification_expires FROM users WHERE verification_token = $1',
      [token]
    );

    if (!user) {
      return res.status(400).json({ error: 'Invalid verification token' });
    }

    if (new Date() > user.verification_expires) {
      return res.status(400).json({ error: 'Verification token expired' });
    }

    await query(
      'UPDATE users SET email_verified = TRUE, verification_token = NULL, verification_expires = NULL WHERE id = $1',
      [user.id]
    );

    res.json({ message: 'Email verified successfully' });
  } catch (error) {
    console.error('Email verification error:', error);
    res.status(500).json({ error: 'Verification failed' });
  }
});

// ============================================================
// RESEND VERIFICATION EMAIL
// ============================================================
router.post('/resend-verification', [
  body('email').isEmail().normalizeEmail(),
], validate, async (req, res) => {
  try {
    const { email } = req.body;

    const user = await getOne(
      'SELECT id, email, email_verified FROM users WHERE email = $1',
      [email]
    );

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (user.email_verified) {
      return res.status(400).json({ error: 'Email already verified' });
    }

    // Generate new verification token
    const verificationToken = uuidv4();
    const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await query(
      'UPDATE users SET verification_token = $1, verification_expires = $2 WHERE id = $3',
      [verificationToken, verificationExpires, user.id]
    );

    await sendVerificationEmail(email, verificationToken);

    res.json({ message: 'Verification email sent' });
  } catch (error) {
    console.error('Resend verification error:', error);
    res.status(500).json({ error: 'Failed to resend verification email' });
  }
});

// ============================================================
// FORGOT PASSWORD
// ============================================================
router.post('/forgot-password', [
  body('email').isEmail().normalizeEmail(),
], validate, async (req, res) => {
  try {
    const { email } = req.body;

    const user = await getOne('SELECT id, email FROM users WHERE email = $1', [email]);

    // Always return success to prevent email enumeration
    if (!user) {
      return res.json({ message: 'If the email exists, a reset link has been sent' });
    }

    // Generate reset token
    const resetToken = uuidv4();
    const resetExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await query(
      'UPDATE users SET reset_token = $1, reset_token_expires = $2 WHERE id = $3',
      [resetToken, resetExpires, user.id]
    );

    await sendPasswordResetEmail(email, resetToken);

    res.json({ message: 'If the email exists, a reset link has been sent' });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Failed to process request' });
  }
});

// ============================================================
// RESET PASSWORD
// ============================================================
router.post('/reset-password', [
  body('token').notEmpty(),
  body('password').isLength({ min: 8 }),
], validate, async (req, res) => {
  try {
    const { token, password } = req.body;

    const user = await getOne(
      'SELECT id FROM users WHERE reset_token = $1 AND reset_token_expires > NOW()',
      [token]
    );

    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }

    // Hash new password
    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    await query(
      'UPDATE users SET password_hash = $1, reset_token = NULL, reset_token_expires = NULL WHERE id = $2',
      [passwordHash, user.id]
    );

    res.json({ message: 'Password reset successfully' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

// ============================================================
// CHANGE PASSWORD (Authenticated)
// ============================================================
router.post('/change-password', [
  body('currentPassword').notEmpty(),
  body('newPassword').isLength({ min: 8 }),
], validate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const userId = req.userId;

    const user = await getOne('SELECT password_hash FROM users WHERE id = $1', [userId]);

    const isValidPassword = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(newPassword, saltRounds);

    await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [passwordHash, userId]);

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Failed to change password' });
  }
});

// ============================================================
// GET CURRENT USER
// ============================================================
router.get('/me', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);

    const user = await getOne(
      `SELECT id, email, first_name, last_name, title, company_id, industry, location, country, bio, avatar_url, phone, linkedin_url, skills, subscription_tier, email_verified, onboarding_completed, onboarding_step, created_at
       FROM users WHERE id = $1`,
      [decoded.userId]
    );

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Get company info
    let company = null;
    if (user.company_id) {
      company = await getOne(
        'SELECT * FROM companies WHERE id = $1',
        [user.company_id]
      );
    }

    res.json({
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      title: user.title,
      company,
      industry: user.industry,
      location: user.location,
      country: user.country,
      bio: user.bio,
      avatarUrl: user.avatar_url,
      phone: user.phone,
      linkedinUrl: user.linkedin_url,
      skills: user.skills,
      subscriptionTier: user.subscription_tier,
      emailVerified: user.email_verified,
      onboardingCompleted: user.onboarding_completed,
      onboardingStep: user.onboarding_step,
      memberSince: user.created_at
    });
  } catch (error) {
    console.error('Get current user error:', error);
    res.status(401).json({ error: 'Invalid token' });
  }
});

// ============================================================
// LOGOUT (Client-side token removal, but we can track it)
// ============================================================
router.post('/logout', (req, res) => {
  // In a production app, you might want to blacklist the token
  res.json({ message: 'Logged out successfully' });
});

// Middleware to verify JWT
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const token = authHeader.split(' ')[1];
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
    req.userId = decoded.userId;
    req.userEmail = decoded.email;
    next();
  });
};

module.exports = { router, authenticateToken, generateToken };
