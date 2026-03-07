/**
 * Messages Routes
 * Real-time messaging with Socket.io integration
 */

const express = require('express');
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { query, getOne, getAll, transaction } = require('../config/database');
const { authenticateToken } = require('./auth');
const { sendNewMessageEmail } = require('../services/email');

const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/messages');
  },
  filename: (req, file, cb) => {
    const uniqueName = `${Date.now()}-${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|pdf|doc|docx|xls|xlsx|zip/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    if (extname && mimetype) {
      return cb(null, true);
    }
    cb(new Error('Invalid file type'));
  }
});

// Validation middleware
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  next();
};

// ============================================================
// GET ALL CONVERSATIONS
// ============================================================
router.get('/conversations', authenticateToken, async (req, res) => {
  try {
    const conversations = await getAll(
      `SELECT 
        c.id,
        CASE WHEN c.participant1_id = $1 THEN c.participant2_id ELSE c.participant1_id END as other_user_id,
        u.first_name, u.last_name, u.title, u.avatar_url,
        c2.name as company_name,
        (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message,
        (SELECT created_at FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_at,
        (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id AND receiver_id = $1 AND read_at IS NULL) as unread_count
       FROM conversations c
       JOIN users u ON u.id = CASE WHEN c.participant1_id = $1 THEN c.participant2_id ELSE c.participant1_id END
       LEFT JOIN companies c2 ON u.company_id = c2.id
       WHERE c.participant1_id = $1 OR c.participant2_id = $1
       ORDER BY last_message_at DESC`,
      [req.userId]
    );

    res.json({ conversations });
  } catch (error) {
    console.error('Get conversations error:', error);
    res.status(500).json({ error: 'Failed to get conversations' });
  }
});

// ============================================================
// GET MESSAGES IN CONVERSATION
// ============================================================
router.get('/conversations/:id', authenticateToken, async (req, res) => {
  try {
    const conversationId = req.params.id;

    // Verify user is part of conversation
    const conversation = await getOne(
      `SELECT * FROM conversations WHERE id = $1 AND (participant1_id = $2 OR participant2_id = $2)`,
      [conversationId, req.userId]
    );

    if (!conversation) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Get messages
    const messages = await getAll(
      `SELECT m.*, u.first_name, u.last_name, u.avatar_url
       FROM messages m
       JOIN users u ON m.sender_id = u.id
       WHERE m.conversation_id = $1
       ORDER BY m.created_at ASC`,
      [conversationId]
    );

    // Mark messages as read
    await query(
      `UPDATE messages SET read_at = NOW() 
       WHERE conversation_id = $1 AND receiver_id = $2 AND read_at IS NULL`,
      [conversationId, req.userId]
    );

    // Get other user info
    const otherUserId = conversation.participant1_id === req.userId ? conversation.participant2_id : conversation.participant1_id;
    const otherUser = await getOne(
      `SELECT u.id, u.first_name, u.last_name, u.title, u.avatar_url, u.industry, c.name as company_name
       FROM users u
       LEFT JOIN companies c ON u.company_id = c.id
       WHERE u.id = $1`,
      [otherUserId]
    );

    res.json({
      conversation: {
        id: conversation.id,
        otherUser,
        messages
      }
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({ error: 'Failed to get messages' });
  }
});

// ============================================================
// START NEW CONVERSATION / SEND MESSAGE
// ============================================================
router.post('/send', authenticateToken, [
  body('receiverId').isUUID(),
  body('content').notEmpty().trim(),
], validate, async (req, res) => {
  try {
    const { receiverId, content } = req.body;
    const senderId = req.userId;

    // Get or create conversation
    let conversation = await getOne(
      `SELECT * FROM conversations 
       WHERE (participant1_id = $1 AND participant2_id = $2) 
          OR (participant1_id = $2 AND participant2_id = $1)`,
      [senderId, receiverId]
    );

    let conversationId;
    if (!conversation) {
      const result = await query(
        `INSERT INTO conversations (participant1_id, participant2_id, created_at)
         VALUES ($1, $2, NOW())
         RETURNING id`,
        [senderId, receiverId]
      );
      conversationId = result.rows[0].id;
    } else {
      conversationId = conversation.id;
    }

    // Insert message
    const messageResult = await query(
      `INSERT INTO messages (sender_id, receiver_id, conversation_id, content, created_at)
       VALUES ($1, $2, $3, $4, NOW())
       RETURNING *`,
      [senderId, receiverId, conversationId, content]
    );

    // Update conversation last_message_at
    await query(
      'UPDATE conversations SET last_message_at = NOW() WHERE id = $1',
      [conversationId]
    );

    const message = messageResult.rows[0];

    // Get sender info
    const sender = await getOne(
      'SELECT first_name, last_name, avatar_url FROM users WHERE id = $1',
      [senderId]
    );

    // Emit real-time message via Socket.io
    const io = req.app.get('io');
    io.to(`user_${receiverId}`).emit('new_message', {
      ...message,
      sender_first_name: sender.first_name,
      sender_last_name: sender.last_name,
      sender_avatar_url: sender.avatar_url
    });

    // Send email notification (async)
    const receiver = await getOne('SELECT email, first_name FROM users WHERE id = $1', [receiverId]);
    sendNewMessageEmail(receiver.email, receiver.first_name, `${sender.first_name} ${sender.last_name}`).catch(console.error);

    res.json({
      message: {
        ...message,
        sender_first_name: sender.first_name,
        sender_last_name: sender.last_name,
        sender_avatar_url: sender.avatar_url
      },
      conversationId
    });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

// ============================================================
// SEND MESSAGE WITH FILE ATTACHMENT
// ============================================================
router.post('/send-with-file', authenticateToken, upload.single('file'), [
  body('receiverId').isUUID(),
  body('content').optional().trim(),
], validate, async (req, res) => {
  try {
    const { receiverId, content } = req.body;
    const senderId = req.userId;

    if (!req.file) {
      return res.status(400).json({ error: 'File is required' });
    }

    // Get or create conversation
    let conversation = await getOne(
      `SELECT * FROM conversations 
       WHERE (participant1_id = $1 AND participant2_id = $2) 
          OR (participant1_id = $2 AND participant2_id = $1)`,
      [senderId, receiverId]
    );

    let conversationId;
    if (!conversation) {
      const result = await query(
        `INSERT INTO conversations (participant1_id, participant2_id, created_at)
         VALUES ($1, $2, NOW())
         RETURNING id`,
        [senderId, receiverId]
      );
      conversationId = result.rows[0].id;
    } else {
      conversationId = conversation.id;
    }

    // File attachment metadata
    const attachments = [{
      filename: req.file.originalname,
      url: `/uploads/messages/${req.file.filename}`,
      mimetype: req.file.mimetype,
      size: req.file.size
    }];

    // Insert message
    const messageResult = await query(
      `INSERT INTO messages (sender_id, receiver_id, conversation_id, content, attachments, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       RETURNING *`,
      [senderId, receiverId, conversationId, content || 'Sent an attachment', JSON.stringify(attachments)]
    );

    // Update conversation last_message_at
    await query(
      'UPDATE conversations SET last_message_at = NOW() WHERE id = $1',
      [conversationId]
    );

    const message = messageResult.rows[0];

    // Emit real-time message via Socket.io
    const io = req.app.get('io');
    io.to(`user_${receiverId}`).emit('new_message', message);

    res.json({ message, conversationId });
  } catch (error) {
    console.error('Send file message error:', error);
    res.status(500).json({ error: 'Failed to send file' });
  }
});

// ============================================================
// MARK MESSAGES AS READ
// ============================================================
router.post('/mark-read', authenticateToken, [
  body('conversationId').isUUID(),
], validate, async (req, res) => {
  try {
    const { conversationId } = req.body;

    await query(
      `UPDATE messages SET read_at = NOW() 
       WHERE conversation_id = $1 AND receiver_id = $2 AND read_at IS NULL`,
      [conversationId, req.userId]
    );

    // Notify sender via socket
    const io = req.app.get('io');
    io.to(`conversation_${conversationId}`).emit('messages_read', {
      conversationId,
      readerId: req.userId
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Mark read error:', error);
    res.status(500).json({ error: 'Failed to mark messages as read' });
  }
});

// ============================================================
// GET UNREAD COUNT
// ============================================================
router.get('/unread-count', authenticateToken, async (req, res) => {
  try {
    const result = await getOne(
      `SELECT COUNT(*) as count FROM messages WHERE receiver_id = $1 AND read_at IS NULL`,
      [req.userId]
    );

    res.json({ unreadCount: parseInt(result.count) });
  } catch (error) {
    console.error('Get unread count error:', error);
    res.status(500).json({ error: 'Failed to get unread count' });
  }
});

// ============================================================
// DELETE MESSAGE
// ============================================================
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const messageId = req.params.id;

    const result = await query(
      `DELETE FROM messages WHERE id = $1 AND sender_id = $2 RETURNING id`,
      [messageId, req.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Message not found' });
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Delete message error:', error);
    res.status(500).json({ error: 'Failed to delete message' });
  }
});

module.exports = { router };
