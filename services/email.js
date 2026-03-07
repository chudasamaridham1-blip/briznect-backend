/**
 * Email Service
 * Handles all transactional emails using Nodemailer
 */

const nodemailer = require('nodemailer');

// Configure email transporter (use environment variables for production)
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.ethereal.email',
  port: process.env.SMTP_PORT || 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER || 'ethereal.user@ethereal.email',
    pass: process.env.SMTP_PASS || 'ethereal.pass',
  },
});

// Email templates
const templates = {
  welcome: (firstName) => ({
    subject: 'Welcome to Briznect - Your B2B Manufacturing Network',
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #6366F1, #8B5CF6); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
          .button { display: inline-block; background: #6366F1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
          .footer { text-align: center; margin-top: 20px; color: #6b7280; font-size: 14px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Welcome to Briznect, ${firstName}!</h1>
          </div>
          <div class="content">
            <p>Thank you for joining Briznect - the world's fastest-growing B2B manufacturing network.</p>
            <p>With Briznect, you can:</p>
            <ul>
              <li>Connect with 125,000+ verified manufacturers worldwide</li>
              <li>Post RFQs and receive competitive quotes</li>
              <li>Find trusted suppliers across 85+ countries</li>
              <li>Use AI-powered tools to match with perfect partners</li>
            </ul>
            <a href="${process.env.CLIENT_URL || 'http://localhost:3000'}/feed" class="button">Get Started</a>
            <p>Complete your profile to get the most out of Briznect:</p>
            <ol>
              <li>Add your company details and certifications</li>
              <li>Connect with at least 5 businesses in your industry</li>
              <li>Post your first RFQ to start receiving quotes</li>
            </ol>
            <div class="footer">
              <p>Best regards,<br>The Briznect Team</p>
              <p>&copy; ${new Date().getFullYear()} Briznect. All rights reserved.</p>
            </div>
          </div>
        </div>
      </body>
      </html>
    `
  }),

  verification: (firstName, token) => ({
    subject: 'Verify your Briznect email',
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #6366F1, #8B5CF6); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
          .button { display: inline-block; background: #6366F1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Verify Your Email</h1>
          </div>
          <div class="content">
            <p>Hi ${firstName},</p>
            <p>Thank you for registering with Briznect. Please verify your email address to activate your account.</p>
            <a href="${process.env.CLIENT_URL || 'http://localhost:3000'}/verify?token=${token}" class="button">Verify Email</a>
            <p>If the button doesn't work, copy and paste this link into your browser:</p>
            <p>${process.env.CLIENT_URL || 'http://localhost:3000'}/verify?token=${token}</p>
            <p>This link will expire in 24 hours.</p>
          </div>
        </div>
      </body>
      </html>
    `
  }),

  passwordReset: (firstName, token) => ({
    subject: 'Reset your Briznect password',
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #6366F1, #8B5CF6); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
          .button { display: inline-block; background: #6366F1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Reset Your Password</h1>
          </div>
          <div class="content">
            <p>Hi ${firstName},</p>
            <p>We received a request to reset your password. Click the button below to create a new password:</p>
            <a href="${process.env.CLIENT_URL || 'http://localhost:3000'}/reset-password?token=${token}" class="button">Reset Password</a>
            <p>If the button doesn't work, copy and paste this link into your browser:</p>
            <p>${process.env.CLIENT_URL || 'http://localhost:3000'}/reset-password?token=${token}</p>
            <p>This link will expire in 1 hour.</p>
            <p>If you didn't request this, please ignore this email.</p>
          </div>
        </div>
      </body>
      </html>
    `
  }),

  newConnection: (firstName, requesterName) => ({
    subject: `${requesterName} wants to connect with you on Briznect`,
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #6366F1, #8B5CF6); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
          .button { display: inline-block; background: #6366F1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>New Connection Request</h1>
          </div>
          <div class="content">
            <p>Hi ${firstName},</p>
            <p><strong>${requesterName}</strong> wants to connect with you on Briznect.</p>
            <a href="${process.env.CLIENT_URL || 'http://localhost:3000'}/network" class="button">View Request</a>
          </div>
        </div>
      </body>
      </html>
    `
  }),

  newMessage: (firstName, senderName) => ({
    subject: `New message from ${senderName} on Briznect`,
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #6366F1, #8B5CF6); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
          .button { display: inline-block; background: #6366F1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>New Message</h1>
          </div>
          <div class="content">
            <p>Hi ${firstName},</p>
            <p>You have a new message from <strong>${senderName}</strong>.</p>
            <a href="${process.env.CLIENT_URL || 'http://localhost:3000'}/messages" class="button">View Message</a>
          </div>
        </div>
      </body>
      </html>
    `
  }),

  newQuote: (firstName, rfqTitle, sellerName) => ({
    subject: `New quote for your RFQ: ${rfqTitle}`,
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #6366F1, #8B5CF6); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
          .button { display: inline-block; background: #6366F1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 20px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>New Quote Received</h1>
          </div>
          <div class="content">
            <p>Hi ${firstName},</p>
            <p><strong>${sellerName}</strong> has submitted a quote for your RFQ: <em>${rfqTitle}</em>.</p>
            <a href="${process.env.CLIENT_URL || 'http://localhost:3000'}/deals" class="button">View Quote</a>
          </div>
        </div>
      </body>
      </html>
    `
  }),

  subscriptionConfirmation: (firstName, plan) => ({
    subject: `Welcome to Briznect ${plan} Plan`,
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #6366F1, #8B5CF6); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 10px 10px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Subscription Confirmed!</h1>
          </div>
          <div class="content">
            <p>Hi ${firstName},</p>
            <p>Your subscription to the <strong>${plan}</strong> plan has been confirmed.</p>
            <p>You now have access to:</p>
            <ul>
              ${plan === 'Business' ? '<li>Unlimited AI assistant queries</li><li>Advanced analytics</li><li>Priority support</li><li>Verified badges</li>' : '<li>Unlimited connections</li><li>Analytics dashboard</li><li>Company page</li>'}
            </ul>
            <a href="${process.env.CLIENT_URL || 'http://localhost:3000'}/feed" class="button">Start Using Briznect</a>
          </div>
        </div>
      </body>
      </html>
    `
  })
};

// Send email helper
const sendEmail = async (to, template, data) => {
  try {
    let templateData;
    switch (template) {
      case 'welcome':
        templateData = templates.welcome(data.firstName);
        break;
      case 'verification':
        templateData = templates.verification(data.firstName, data.token);
        break;
      case 'passwordReset':
        templateData = templates.passwordReset(data.firstName, data.token);
        break;
      case 'newConnection':
        templateData = templates.newConnection(data.firstName, data.requesterName);
        break;
      case 'newMessage':
        templateData = templates.newMessage(data.firstName, data.senderName);
        break;
      case 'newQuote':
        templateData = templates.newQuote(data.firstName, data.rfqTitle, data.sellerName);
        break;
      case 'subscriptionConfirmation':
        templateData = templates.subscriptionConfirmation(data.firstName, data.plan);
        break;
      default:
        throw new Error('Unknown email template');
    }

    const info = await transporter.sendMail({
      from: '"Briznect" <noreply@briznect.com>',
      to,
      subject: templateData.subject,
      html: templateData.html,
    });

    console.log('Email sent:', info.messageId);
    return info;
  } catch (error) {
    console.error('Email send error:', error);
    // Don't throw - email failures shouldn't break the main flow
    return null;
  }
};

// Convenience functions
const sendWelcomeEmail = (email, firstName) => sendEmail(email, 'welcome', { firstName });
const sendVerificationEmail = (email, token) => sendEmail(email, 'verification', { firstName: 'User', token });
const sendPasswordResetEmail = (email, token) => sendEmail(email, 'passwordReset', { firstName: 'User', token });
const sendNewConnectionEmail = (email, firstName, requesterName) => sendEmail(email, 'newConnection', { firstName, requesterName });
const sendNewMessageEmail = (email, firstName, senderName) => sendEmail(email, 'newMessage', { firstName, senderName });
const sendNewQuoteEmail = (email, firstName, rfqTitle, sellerName) => sendEmail(email, 'newQuote', { firstName, rfqTitle, sellerName });
const sendSubscriptionConfirmation = (email, firstName, plan) => sendEmail(email, 'subscriptionConfirmation', { firstName, plan });

module.exports = {
  transporter,
  sendEmail,
  sendWelcomeEmail,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendNewConnectionEmail,
  sendNewMessageEmail,
  sendNewQuoteEmail,
  sendSubscriptionConfirmation
};
