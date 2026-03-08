const express = require('express');
const router = express.Router();
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');

// GET /api/messages/conversations
router.get('/conversations', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT DISTINCT ON (chat_id)
        m.chat_id,
        m.content as last_message,
        m.created_at as last_time,
        CASE WHEN m.sender_id = $1 THEN m.receiver_id ELSE m.sender_id END as other_user_id,
        u.first_name, u.last_name, u.company, u.avatar, u.is_online,
        (SELECT COUNT(*) FROM messages m2 WHERE m2.chat_id = m.chat_id AND m2.receiver_id = $1 AND m2.read_at IS NULL) as unread
       FROM messages m
       JOIN users u ON u.id = CASE WHEN m.sender_id = $1 THEN m.receiver_id ELSE m.sender_id END
       WHERE m.sender_id = $1 OR m.receiver_id = $1
       ORDER BY chat_id, m.created_at DESC`,
      [req.userId]
    );
    const conversations = result.rows.map(c => ({
      id: c.other_user_id,
      chatId: c.chat_id,
      name: `${c.first_name} ${c.last_name}`,
      initials: `${c.first_name[0]}${c.last_name[0]}`.toUpperCase(),
      company: c.company,
      online: c.is_online,
      lastMessage: c.last_message,
      time: new Date(c.last_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      unread: parseInt(c.unread) || 0
    }));
    res.json({ conversations });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to get conversations' });
  }
});

// GET /api/messages/conversations/:id  (by userId - creates/gets chat)
router.get('/conversations/:id', authenticate, async (req, res) => {
  const otherId = req.params.id;
  const chatId = [req.userId, otherId].sort().join('_');
  try {
    const result = await db.query(
      `SELECT m.id, m.sender_id, m.content, m.created_at, m.read_at,
        CASE WHEN m.sender_id = $1 THEN 'me' ELSE 'other' END as sender
       FROM messages m
       WHERE m.chat_id = $2
       ORDER BY m.created_at ASC`,
      [req.userId, chatId]
    );
    // Mark as read
    await db.query('UPDATE messages SET read_at = NOW() WHERE chat_id = $1 AND receiver_id = $2 AND read_at IS NULL', [chatId, req.userId]);

    const other = await db.query('SELECT id, first_name, last_name, company, avatar, is_online FROM users WHERE id = $1', [otherId]);

    res.json({
      conversation: {
        chatId,
        user: other.rows[0],
        messages: result.rows.map(m => ({
          id: m.id,
          sender: m.sender,
          text: m.content,
          content: m.content,
          time: new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          createdAt: m.created_at
        }))
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to get messages' });
  }
});

// POST /api/messages/send
router.post('/send', authenticate, async (req, res) => {
  const { receiverId, content } = req.body;
  if (!receiverId || !content?.trim()) return res.status(400).json({ error: 'receiverId and content required' });

  const chatId = [req.userId, receiverId].sort().join('_');
  try {
    const result = await db.query(
      `INSERT INTO messages (sender_id, receiver_id, chat_id, content) VALUES ($1,$2,$3,$4) RETURNING *`,
      [req.userId, receiverId, chatId, content.trim()]
    );
    const message = result.rows[0];

    // Create notification
    await db.query(
      `INSERT INTO notifications (user_id, type, title, message) VALUES ($1, 'message', 'New message', $2)`,
      [receiverId, 'You have a new message']
    );

    // Emit via socket if available
    const io = req.app.get('io');
    if (io) {
      io.to(`user_${receiverId}`).emit('message_notification', { message, sender: req.userId });
      io.to(`chat_${chatId}`).emit('new_message', message);
    }

    res.status(201).json({ message });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

// GET /api/messages/unread-count
router.get('/unread-count', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT COUNT(*) FROM messages WHERE receiver_id = $1 AND read_at IS NULL',
      [req.userId]
    );
    res.json({ count: parseInt(result.rows[0].count) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get unread count' });
  }
});

module.exports = { router };
