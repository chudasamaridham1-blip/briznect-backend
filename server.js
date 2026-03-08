/**
 * Briznect Backend API Server
 * Node.js + Express + PostgreSQL + Socket.io
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

// Initialize Express
const app = express();
const server = http.createServer(app);

// Socket.io for real-time messaging
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    methods: ['GET', 'POST']
  }
});

// Middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      styleSrcElem: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      scriptSrcAttr: ["'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'", "ws:", "wss:"],
    },
  },
}));
app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:3000',
  credentials: true
}));
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Static files for uploads
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Serve static frontend files
app.use(express.static(path.join(__dirname), {
  index: 'index.html'
}));

// Serve index.html for root route
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Import routes
const authRoutes = require('./routes/auth').router;
const userRoutes = require('./routes/users').router;
const postRoutes = require('./routes/posts').router;
const messageRoutes = require('./routes/messages').router;
const companyRoutes = require('./routes/companies').router;
const rfqRoutes = require('./routes/rfq').router;
const searchRoutes = require('./routes/search').router;
const paymentRoutes = require('./routes/payments').router;
const aiRoutes = require('./routes/ai').router;
const analyticsRoutes = require('./routes/analytics').router;
const verificationRoutes = require('./routes/verification').router;
const notificationRoutes = require('./routes/notifications').router;

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/companies', companyRoutes);
app.use('/api/rfq', rfqRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/verification', verificationRoutes);
app.use('/api/notifications', notificationRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: '1.0.0'
  });
});

// Stats endpoint for landing page
app.get('/api/stats', async (req, res) => {
  const db = require('./config/database');
  try {
    const userCount = await db.query('SELECT COUNT(*) FROM users');
    const companyCount = await db.query('SELECT COUNT(*) FROM companies');
    const dealCount = await db.query("SELECT COUNT(*) FROM rfqs WHERE status = 'completed'");
    const countryCount = await db.query(`
      SELECT COUNT(DISTINCT country) as count FROM (
        SELECT country FROM users WHERE country IS NOT NULL
        UNION ALL
        SELECT country FROM companies WHERE country IS NOT NULL
      ) as combined
    `);

    res.json({
      manufacturers: parseInt(companyCount.rows[0].count) || 0,
      deals: parseInt(dealCount.rows[0].count) || 0,
      countries: parseInt(countryCount.rows[0].count) || 0,
      users: parseInt(userCount.rows[0].count) || 0
    });
  } catch (error) {
    // Return demo stats if DB not ready
    res.json({
      manufacturers: 125000,
      deals: 4500,
      countries: 85,
      users: 89000
    });
  }
});

// Socket.io connection handling
const jwt = require('jsonwebtoken');
if (!process.env.JWT_SECRET) {
  throw new Error('FATAL: JWT_SECRET environment variable is not set. Refusing to start.');
}
const JWT_SECRET = process.env.JWT_SECRET;

io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (token) {
    jwt.verify(token, JWT_SECRET, (err, decoded) => {
      if (err) return next(new Error('Authentication error'));
      socket.userId = decoded.userId;
      next();
    });
  } else {
    next(new Error('Authentication error'));
  }
});

io.on('connection', (socket) => {
  console.log('User connected:', socket.userId);

  // Join user's personal room
  socket.join(`user_${socket.userId}`);

  // Handle joining chat rooms
  socket.on('join_chat', (chatId) => {
    socket.join(`chat_${chatId}`);
    console.log(`User ${socket.userId} joined chat ${chatId}`);
  });

  // Handle sending messages
  socket.on('send_message', async (data) => {
    const { chatId, receiverId, content, attachments } = data;
    
    // Save message to database
    const db = require('./config/database');
    try {
      const result = await db.query(
        `INSERT INTO messages (sender_id, receiver_id, chat_id, content, attachments, created_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         RETURNING *`,
        [socket.userId, receiverId, chatId, content, attachments || null]
      );
      
      const message = result.rows[0];
      
      // Emit to chat room
      io.to(`chat_${chatId}`).emit('new_message', message);
      
      // Emit to receiver
      io.to(`user_${receiverId}`).emit('message_notification', {
        message,
        sender: socket.userId
      });
    } catch (error) {
      console.error('Error saving message:', error);
    }
  });

  // Handle typing indicator
  socket.on('typing', (data) => {
    socket.to(`chat_${data.chatId}`).emit('user_typing', {
      userId: socket.userId,
      isTyping: data.isTyping
    });
  });

  // Handle read receipts
  socket.on('mark_read', async (data) => {
    const { chatId, messageId } = data;
    const db = require('./config/database');
    try {
      await db.query(
        'UPDATE messages SET read_at = NOW() WHERE id = $1 AND receiver_id = $2',
        [messageId, socket.userId]
      );
      io.to(`chat_${chatId}`).emit('message_read', { messageId });
    } catch (error) {
      console.error('Error marking message as read:', error);
    }
  });

  // Handle disconnection
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.userId);
  });
});

// Make io accessible to routes
app.set('io', io);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    error: 'Internal Server Error',
    message: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

// Start server
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Briznect API Server running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
});

module.exports = { app, server, io };
