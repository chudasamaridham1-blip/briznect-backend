/**
 * Briznect - Manufacturing Business Network
 * Main Application JavaScript
 * Now with real backend API integration
 */

// ============================================================
// API CONFIGURATION
// ============================================================
const API_BASE_URL = 'http://localhost:3001/api';

// ============================================================
// API CLIENT
// ============================================================
const apiClient = {
  token: localStorage.getItem('briznect_token'),

  async request(endpoint, options = {}) {
    const url = `${API_BASE_URL}${endpoint}`;
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    try {
      const response = await fetch(url, {
        ...options,
        headers
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Request failed');
      }

      return data;
    } catch (error) {
      console.error('API Error:', error);
      throw error;
    }
  },

  // Auth
  async register(userData) {
    return this.request('/auth/register', { method: 'POST', body: JSON.stringify(userData) });
  },

  async login(email, password) {
    const data = await this.request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (data.token) {
      this.token = data.token;
      localStorage.setItem('briznect_token', data.token);
    }
    return data;
  },

  async getMe() {
    return this.request('/auth/me');
  },

  async logout() {
    this.token = null;
    localStorage.removeItem('briznect_token');
  },

  // Posts
  async getPosts(filter = 'top', page = 1) {
    return this.request(`/posts?filter=${filter}&page=${page}`);
  },

  async createPost(content, tags) {
    return this.request('/posts', { method: 'POST', body: JSON.stringify({ content, tags }) });
  },

  async likePost(postId) {
    return this.request(`/posts/${postId}/like`, { method: 'POST' });
  },

  // Users
  async getUser(id) {
    return this.request(`/users/${id}`);
  },

  async getConnections(userId) {
    return this.request(`/users/${userId}/connections`);
  },

  async connect(userId, message) {
    return this.request('/users/connect', { method: 'POST', body: JSON.stringify({ userId, message }) });
  },

  async getSuggestions() {
    return this.request('/users/suggestions');
  },

  async getPendingRequests() {
    return this.request('/users/connections/pending');
  },

  async respondToConnection(connectionId, action) {
    return this.request('/users/connect/respond', { method: 'POST', body: JSON.stringify({ connectionId, action }) });
  },

  async updateProfile(data) {
    return this.request('/users/profile', { method: 'PUT', body: JSON.stringify(data) });
  },

  // Messages
  async getConversations() {
    return this.request('/messages/conversations');
  },

  async getMessages(conversationId) {
    return this.request(`/messages/conversations/${conversationId}`);
  },

  async sendMessage(receiverId, content) {
    return this.request('/messages/send', { method: 'POST', body: JSON.stringify({ receiverId, content }) });
  },

  async getUnreadCount() {
    return this.request('/messages/unread-count');
  },

  // Companies
  async getCompanies(industry, page) {
    const params = new URLSearchParams();
    if (industry) params.append('industry', industry);
    if (page) params.append('page', page);
    return this.request(`/companies?${params}`);
  },

  async getCompany(id) {
    return this.request(`/companies/${id}`);
  },

  async createCompany(data) {
    return this.request('/companies', { method: 'POST', body: JSON.stringify(data) });
  },

  // RFQs
  async getRFQs(status, category, page) {
    const params = new URLSearchParams();
    if (status) params.append('status', status);
    if (category) params.append('category', category);
    if (page) params.append('page', page);
    return this.request(`/rfq?${params}`);
  },

  async getRFQ(id) {
    return this.request(`/rfq/${id}`);
  },

  async createRFQ(data) {
    return this.request('/rfq', { method: 'POST', body: JSON.stringify(data) });
  },

  async submitQuote(rfqId, data) {
    return this.request(`/rfq/${rfqId}/quote`, { method: 'POST', body: JSON.stringify(data) });
  },

  async getMyRFQs() {
    return this.request('/rfq/my/list');
  },

  // Search
  async search(query, type) {
    const params = new URLSearchParams({ q: query });
    if (type) params.append('type', type);
    return this.request(`/search?${params}`);
  },

  // Payments
  async getPlans() {
    return this.request('/payments/plans');
  },

  async createCheckoutSession(plan) {
    return this.request('/payments/create-checkout-session', { method: 'POST', body: JSON.stringify({ plan }) });
  },

  async getSubscription() {
    return this.request('/payments/subscription');
  },

  // AI
  async chatWithAI(message, conversationId) {
    return this.request('/ai/chat', { method: 'POST', body: JSON.stringify({ message, conversationId }) });
  },

  async findPartners(data) {
    return this.request('/ai/find-partners', { method: 'POST', body: JSON.stringify(data) });
  },

  async draftRFQ(data) {
    return this.request('/ai/draft-rfq', { method: 'POST', body: JSON.stringify(data) });
  },

  async getMarketInsights(industry, region) {
    return this.request('/ai/market-insights', { method: 'POST', body: JSON.stringify({ industry, region }) });
  },

  // Analytics
  async getAnalytics() {
    return this.request('/analytics');
  },

  // Notifications
  async getNotifications(page, unreadOnly) {
    const params = new URLSearchParams({ page });
    if (unreadOnly) params.append('unreadOnly', 'true');
    return this.request(`/notifications?${params}`);
  },

  async markNotificationsRead(ids) {
    return this.request('/notifications/mark-read', { method: 'POST', body: JSON.stringify({ notificationIds: ids }) });
  },

  // Verification
  async submitVerification(documentType, document, notes) {
    const formData = new FormData();
    formData.append('documentType', documentType);
    formData.append('document', document);
    if (notes) formData.append('notes', notes);

    const response = await fetch(`${API_BASE_URL}/verification/submit`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${this.token}` },
      body: formData
    });
    return response.json();
  },

  async getVerificationStatus() {
    return this.request('/verification/status');
  },

  // Stats
  async getStats() {
    return this.request('/stats');
  }
};

// ============================================================
// APP STATE
// ============================================================
const AppState = {
  currentUser: null,
  currentPage: 'landing',
  activeChatId: null,
  posts: [],
  chatMessages: {},
  notifications: [],
  unreadCount: 0,
  isOnline: false
};

// Demo data fallback when API unavailable
const DEMO_MODE = true; // Set to false when backend is running

// Sample data (used in demo mode or as fallback)
const SAMPLE_USERS = [
  {
    id: 1, firstName: 'Arjun', lastName: 'Mehta', email: 'arjun@mehtasteel.com',
    company: 'Mehta Steel Works Pvt. Ltd.', industry: 'Metal Fabrication',
    title: 'CEO & Founder', location: 'Mumbai, India', type: 'manufacturer',
    avatar: null, initials: 'AM', connections: 512, verified: true,
    skills: ['Steel Manufacturing', 'Export Management', 'B2B Sales'],
    country: 'India'
  }
];

const NETWORK_PEOPLE = [
  { id: 2, name: 'Rajesh Kumar', title: 'MD', company: 'Kumar Auto Parts', industry: 'Automotive Parts', location: 'Pune, India', type: 'manufacturer', initials: 'RK', mutual: 12, verified: true },
  { id: 3, name: 'Priya Sharma', title: 'Director', company: 'Sharma Pharma Industries', industry: 'Pharmaceuticals', location: 'Ahmedabad, India', type: 'manufacturer', initials: 'PS', mutual: 8, verified: true },
  { id: 4, name: 'Wei Zhang', title: 'CEO', company: 'Shenzhen ElecTech Co.', industry: 'Electronics', location: 'Shenzhen, China', type: 'manufacturer', initials: 'WZ', mutual: 5, verified: true },
  { id: 5, name: 'Hans Mueller', title: 'VP Operations', company: 'Mueller Precision GmbH', industry: 'Metal Fabrication', location: 'Stuttgart, Germany', type: 'manufacturer', initials: 'HM', mutual: 3, verified: true },
  { id: 6, name: 'Anita Patel', title: 'Founder', company: 'Patel Textiles', industry: 'Textiles & Apparel', location: 'Surat, India', type: 'manufacturer', initials: 'AP', mutual: 20, verified: false },
  { id: 7, name: 'Robert Chen', title: 'CEO', company: 'Pacific Packaging Solutions', industry: 'Packaging', location: 'Shanghai, China', type: 'supplier', initials: 'RC', mutual: 7, verified: true },
  { id: 8, name: 'Sunita Nair', title: 'GM Procurement', company: 'InfraBuild India Ltd.', industry: 'Construction Materials', location: 'Bangalore, India', type: 'buyer', initials: 'SN', mutual: 15, verified: true },
  { id: 9, name: 'Ahmed Al-Rashid', title: 'Director', company: 'Gulf Industrial Trading', industry: 'Metal Fabrication', location: 'Dubai, UAE', type: 'distributor', initials: 'AA', mutual: 4, verified: true },
  { id: 10, name: 'Maria Santos', title: 'CEO', company: 'Santos Food Processing', industry: 'Food Processing', location: 'São Paulo, Brazil', type: 'manufacturer', initials: 'MS', mutual: 2, verified: false },
  { id: 11, name: 'Vikram Singh', title: 'COO', company: 'Singh Plastics & Polymers', industry: 'Plastics & Rubber', location: 'Delhi, India', type: 'manufacturer', initials: 'VS', mutual: 9, verified: true },
  { id: 12, name: 'Yuki Tanaka', title: 'Business Dev Manager', company: 'Tanaka Electrical KK', industry: 'Electrical Equipment', location: 'Osaka, Japan', type: 'manufacturer', initials: 'YT', mutual: 6, verified: true },
];

const PENDING_INVITATIONS = [
  { id: 13, name: 'Deepak Joshi', company: 'Joshi Chemical Works', initials: 'DJ', industry: 'Chemicals' },
  { id: 14, name: 'Lisa Wang', company: 'Wang Medical Devices', initials: 'LW', industry: 'Medical Devices' },
  { id: 15, name: 'Suresh Reddy', company: 'Reddy Agri Equipment', initials: 'SR', industry: 'Agriculture Equipment' },
];

const SAMPLE_POSTS = [
  {
    id: 1, authorId: 2, authorName: 'Rajesh Kumar', authorTitle: 'MD · Kumar Auto Parts', authorInitials: 'RK',
    time: '2 hours ago', content: `🚀 Exciting news! Kumar Auto Parts has just completed ISO/TS 16949 certification for our new precision machining line.\n\nThis means we can now supply TIER-1 automotive components directly to OEMs. Our capacity: 50,000 units/month for engine brackets, transmission housings, and suspension parts.\n\nLooking for partnerships with: Automotive OEMs, Tier-1 suppliers, Export buyers in EU & US.\n\nDM me if you're interested in discussing supply contracts! 🏭`,
    likes: 124, comments: 18, shares: 9, liked: false,
    tags: ['#AutomotiveManufacturing', '#ISO16949', '#B2B', '#Exports']
  },
  {
    id: 2, authorId: 3, authorName: 'Priya Sharma', authorTitle: 'Director · Sharma Pharma Industries', authorInitials: 'PS',
    time: '5 hours ago', content: `📊 Market Insight: India's pharmaceutical API market is set to reach $16.7 billion by 2026.\n\nAt Sharma Pharma, we've been ahead of this curve. Here's what we're seeing:\n\n✅ 40% increase in API export inquiries from EU\n✅ Growing demand from Africa & Latin America\n✅ WHO-GMP certification becoming table stakes\n\nManufacturers looking to enter API supply chain — this is the decade to move. Happy to discuss collaboration opportunities for contract manufacturing.\n\nWhat trends are you watching in pharma manufacturing? 💊`,
    likes: 89, comments: 24, shares: 15, liked: false,
    tags: ['#Pharma', '#APIManufacturing', '#MakeInIndia', '#Exports']
  },
  {
    id: 3, authorId: 4, authorName: 'Wei Zhang', authorTitle: 'CEO · Shenzhen ElecTech Co.', authorInitials: 'WZ',
    time: '1 day ago', content: `🔌 Seeking Indian manufacturing partners for EMS (Electronics Manufacturing Services)\n\nShenzhen ElecTech is looking to establish co-manufacturing partnerships in India as part of our China+1 strategy.\n\nWhat we bring:\n• Component sourcing network\n• Advanced SMT technology transfer\n• Long-term purchase commitments\n\nWhat we need:\n• Indian PCB assembly manufacturer (50,000 sq ft+ facility)\n• ISO 9001 & IPC-A-610 compliance\n• Located near port cities preferred\n\nSend me a connection request or DM with your company profile 🤝`,
    likes: 203, comments: 41, shares: 28, liked: false,
    tags: ['#Electronics', '#EMS', '#CMContract', '#ChinaPlusOne', '#Manufacturing']
  },
  {
    id: 4, authorId: 5, authorName: 'Hans Mueller', authorTitle: 'VP Operations · Mueller Precision GmbH', authorInitials: 'HM',
    time: '2 days ago', content: `🏆 Milestone: Mueller Precision GmbH has achieved 0.002mm tolerance consistency across our CNC milling operations fleet-wide!\n\nThis level of precision places us in the top 3% of European precision component manufacturers. We serve aerospace, defense, and high-end automotive sectors.\n\nCurrently available capacity: 15% for new long-term contracts.\n\nCapabilities: 5-axis CNC, EDM, Swiss turning, CMM inspection\nMaterials: Titanium, Inconel, hardened steel, aerospace aluminum\n\n#PrecisionManufacturing #Aerospace #DefenseManufacturing`,
    likes: 156, comments: 29, shares: 12, liked: false,
    tags: ['#PrecisionManufacturing', '#Aerospace', '#CNC', '#Germany']
  },
];

const CHAT_CONTACTS = [
  { id: 2, name: 'Rajesh Kumar', company: 'Kumar Auto Parts', initials: 'RK', online: true, lastMessage: 'Sure, let me send you our product catalog and pricing sheet.', time: '10:32 AM', unread: 2 },
  { id: 3, name: 'Priya Sharma', company: 'Sharma Pharma', initials: 'PS', online: false, lastMessage: 'That sounds great! Can we schedule a video call this week?', time: '9:15 AM', unread: 1 },
  { id: 4, name: 'Wei Zhang', company: 'Shenzhen ElecTech', initials: 'WZ', online: true, lastMessage: 'We would need minimum 3 months trial order before long-term contract.', time: 'Yesterday', unread: 0 },
  { id: 5, name: 'Hans Mueller', company: 'Mueller Precision GmbH', initials: 'HM', online: false, lastMessage: 'I have reviewed your RFQ. Pricing attached.', time: 'Mon', unread: 0 },
  { id: 8, name: 'Sunita Nair', company: 'InfraBuild India', initials: 'SN', online: true, lastMessage: 'We need 500 MT of TMT bars, Fe500D grade. Can you quote?', time: 'Mon', unread: 0 },
];

const SAMPLE_MESSAGES = {
  2: [
    { id: 1, sender: 'other', text: 'Hi Arjun! I came across your profile and saw you supply TMT bars. We are looking for a reliable steel supplier for our auto parts factory.', time: '10:15 AM' },
    { id: 2, sender: 'me', text: 'Hi Rajesh! Thanks for reaching out. Yes, we supply TMT bars and structural steel to auto component manufacturers across Pune and Nasik belt. What are your monthly requirements?', time: '10:18 AM' },
    { id: 3, sender: 'other', text: 'We need about 80-100 MT per month. High tension grade, consistent dimensions. Can you do that?', time: '10:25 AM' },
    { id: 4, sender: 'me', text: '100 MT per month is very much within our capacity. We have 3 production lines running. Let me share our spec sheet and pricing.', time: '10:28 AM' },
    { id: 5, sender: 'other', text: 'Sure, let me send you our product catalog and pricing sheet.', time: '10:32 AM' },
  ],
  3: [
    { id: 1, sender: 'other', text: 'Namaste Arjun ji! I read your post about exports. We are also looking to expand our API exports to EU. Can we collaborate?', time: '9:05 AM' },
    { id: 2, sender: 'me', text: 'Namaste Priya ji! Interesting. What APIs are you manufacturing? We can look at distribution partnerships.', time: '9:10 AM' },
    { id: 3, sender: 'other', text: 'Paracetamol, Ibuprofen, and some specialty APIs. All WHO-GMP certified. EU buyers are asking for supply chain diversification.', time: '9:12 AM' },
    { id: 4, sender: 'other', text: 'That sounds great! Can we schedule a video call this week?', time: '9:15 AM' },
  ],
};

const RFQ_SAMPLE = [
  { id: 1, title: 'CNC Aluminum Parts - 5000 units', category: 'CNC Machining', quantity: '5000', status: 'open', company: 'AutoParts Inc.', location: 'Detroit, USA', posted: '2 hours ago' },
  { id: 2, title: 'Steel Fasteners - Monthly Supply', category: 'Fasteners', quantity: '50,000/month', status: 'open', company: 'BuildCorp', location: 'London, UK', posted: '5 hours ago' },
  { id: 3, title: 'PCB Assembly - 10,000 units', category: 'Electronics', quantity: '10,000', status: 'quoted', company: 'TechGadgets Ltd.', location: 'Shenzhen, China', posted: '1 day ago' },
  { id: 4, title: 'Textile Fabrics - 10000 meters', category: 'Textiles', quantity: '10,000m', status: 'open', company: 'Fashion House', location: 'Milan, Italy', posted: '2 days ago' },
];

// ============================================================
// AUTHENTICATION HANDLERS
// ============================================================
async function handleRegister(e) {
  e.preventDefault();
  const form = e.target;
  const formData = new FormData(form);
  
  const userData = {
    email: formData.get('email'),
    password: formData.get('password'),
    firstName: formData.get('firstName'),
    lastName: formData.get('lastName'),
    company: formData.get('company'),
    title: formData.get('title'),
    industry: formData.get('industry'),
    location: formData.get('location'),
    country: formData.get('country')
  };

  try {
    if (DEMO_MODE) {
      // Demo mode - simulate registration
      localStorage.setItem('briznect_token', 'demo_token');
      AppState.currentUser = { ...SAMPLE_USERS[0], ...userData };
      showPage('feed');
      showToast('Registration successful! Welcome to Briznect.');
    } else {
      const result = await apiClient.register(userData);
      AppState.currentUser = result.user;
      showPage('feed');
      showToast(result.message || 'Registration successful!');
    }
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const form = e.target;
  const email = form.querySelector('input[type="email"]').value;
  const password = form.querySelector('input[type="password"]').value;

  try {
    if (DEMO_MODE) {
      // Demo mode - simulate login
      localStorage.setItem('briznect_token', 'demo_token');
      AppState.currentUser = SAMPLE_USERS[0];
      AppState.isOnline = true;
      showPage('feed');
      showToast('Login successful! Welcome back.');
    } else {
      const result = await apiClient.login(email, password);
      AppState.currentUser = result.user;
      AppState.isOnline = true;
      showPage('feed');
    }
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function handleLogout() {
  if (!DEMO_MODE) {
    apiClient.logout();
  }
  AppState.currentUser = null;
  AppState.isOnline = false;
  localStorage.removeItem('briznect_token');
  showPage('landing');
  showToast('Logged out successfully');
}

// ============================================================
// POSTS & FEED
// ============================================================
async function loadPosts(filter = 'top') {
  const feedContainer = document.getElementById('feed-posts');
  if (!feedContainer) return;

  feedContainer.innerHTML = '<div class="loading"><div class="spinner"></div><p>Loading posts...</p></div>';

  try {
    let posts;
    if (DEMO_MODE) {
      posts = SAMPLE_POSTS;
    } else {
      const result = await apiClient.getPosts(filter);
      posts = result.posts;
    }
    AppState.posts = posts;
    renderPosts(posts);
  } catch (error) {
    console.error('Error loading posts:', error);
    // Fallback to demo data
    AppState.posts = SAMPLE_POSTS;
    renderPosts(SAMPLE_POSTS);
  }
}

function renderPosts(posts) {
  const feedContainer = document.getElementById('feed-posts');
  if (!feedContainer) return;

  if (posts.length === 0) {
    feedContainer.innerHTML = '<div class="empty-state"><p>No posts yet. Be the first to share!</p></div>';
    return;
  }

  feedContainer.innerHTML = posts.map(post => `
    <div class="post-card" data-post-id="${post.id}">
      <div class="post-header">
        <div class="post-avatar">${post.authorInitials || (post.author?.initials) || '?'}</div>
        <div class="post-meta">
          <div class="post-author">${post.authorName || (post.author?.firstName + ' ' + post.author?.lastName) || 'Unknown'}</div>
          <div class="post-title">${post.authorTitle || (post.author?.title) || ''}</div>
          <div class="post-time">${post.time || (new Date(post.createdAt)).toLocaleDateString()}</div>
        </div>
        ${post.tags ? `<div class="post-tags">${post.tags.map(t => `<span class="tag">${t}</span>`).join('')}</div>` : ''}
      </div>
      <div class="post-content">${post.content.replace(/\n/g, '<br>')}</div>
      <div class="post-actions">
        <button class="action-btn ${post.liked ? 'liked' : ''}" onclick="handleLike(${post.id})">
          <span class="icon">${post.liked ? '❤️' : '🤍'}</span>
          <span class="count">${post.likes || post.likesCount || 0}</span>
        </button>
        <button class="action-btn" onclick="showComments(${post.id})">
          <span class="icon">💬</span>
          <span class="count">${post.comments || post.commentsCount || 0}</span>
        </button>
        <button class="action-btn" onclick="handleShare(${post.id})">
          <span class="icon">🔄</span>
          <span class="count">${post.shares || post.sharesCount || 0}</span>
        </button>
      </div>
    </div>
  `).join('');
}

async function handleLike(postId) {
  try {
    const post = AppState.posts.find(p => p.id === postId);
    if (!post) return;

    if (!DEMO_MODE) {
      await apiClient.likePost(postId);
    }

    post.liked = !post.liked;
    post.likes = post.liked ? (post.likes || post.likesCount || 0) + 1 : (post.likes || post.likesCount || 0) - 1;
    renderPosts(AppState.posts);
  } catch (error) {
    console.error('Like error:', error);
    // Demo mode toggle
    const post = AppState.posts.find(p => p.id === postId);
    if (post) {
      post.liked = !post.liked;
      post.likes = post.liked ? (post.likes || 0) + 1 : (post.likes || 1) - 1;
      renderPosts(AppState.posts);
    }
  }
}

async function handleCreatePost(e) {
  e.preventDefault();
  const form = e.target;
  const content = form.querySelector('textarea').value;
  const tagsInput = form.querySelector('input[type="text"]').value;
  const tags = tagsInput ? tagsInput.split(',').map(t => t.trim()) : [];

  if (!content.trim()) {
    showToast('Please write something to post', 'error');
    return;
  }

  try {
    if (DEMO_MODE) {
      const newPost = {
        id: Date.now(),
        authorId: AppState.currentUser?.id || 1,
        authorName: `${AppState.currentUser?.firstName || 'Arjun'} ${AppState.currentUser?.lastName || 'Mehta'}`,
        authorTitle: `${AppState.currentUser?.title || 'CEO'} · ${AppState.currentUser?.company || 'Mehta Steel'}`,
        authorInitials: AppState.currentUser?.initials || 'AM',
        time: 'Just now',
        content,
        tags,
        likes: 0,
        comments: 0,
        shares: 0,
        liked: false
      };
      AppState.posts.unshift(newPost);
      renderPosts(AppState.posts);
    } else {
      await apiClient.createPost(content, tags);
      loadPosts();
    }
    
    form.reset();
    showToast('Post created successfully!');
    closeModal('create-post-modal');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

// ============================================================
// NETWORK & CONNECTIONS
// ============================================================
async function loadNetwork() {
  const networkGrid = document.getElementById('network-grid');
  if (!networkGrid) return;

  networkGrid.innerHTML = '<div class="loading"><div class="spinner"></div></div>';

  try {
    let people;
    if (DEMO_MODE) {
      people = NETWORK_PEOPLE;
    } else {
      const result = await apiClient.getSuggestions();
      people = result.suggestions;
    }
    
    networkGrid.innerHTML = people.map(person => `
      <div class="network-card">
        <div class="network-avatar">${person.initials || (person.firstName?.[0] + person.lastName?.[0]) || '?'}</div>
        <div class="network-name">${person.name || (person.firstName + ' ' + person.lastName)}</div>
        <div class="network-title">${person.title || ''}</div>
        <div class="network-company">${person.company || ''}</div>
        <div class="network-meta">
          <span class="industry">${person.industry}</span>
          <span class="location">${person.location}</span>
        </div>
        ${person.verified ? '<div class="verified-badge">✓ Verified</div>' : ''}
        <div class="mutual">${person.mutual || 0} mutual connections</div>
        <button class="connect-btn" onclick="handleConnect(${person.id})">Connect</button>
      </div>
    `).join('');
  } catch (error) {
    console.error('Network load error:', error);
    networkGrid.innerHTML = NETWORK_PEOPLE.map(person => `
      <div class="network-card">
        <div class="network-avatar">${person.initials}</div>
        <div class="network-name">${person.name}</div>
        <div class="network-title">${person.title}</div>
        <div class="network-company">${person.company}</div>
        <div class="network-meta">
          <span class="industry">${person.industry}</span>
          <span class="location">${person.location}</span>
        </div>
        ${person.verified ? '<div class="verified-badge">✓ Verified</div>' : ''}
        <div class="mutual">${person.mutual} mutual connections</div>
        <button class="connect-btn" onclick="handleConnect(${person.id})">Connect</button>
      </div>
    `).join('');
  }
}

async function handleConnect(userId) {
  try {
    if (!DEMO_MODE) {
      await apiClient.connect(userId, 'Hi! I would like to connect with you on Briznect.');
    }
    showToast('Connection request sent!');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

// ============================================================
// MESSAGES
// ============================================================
async function loadConversations() {
  const chatList = document.getElementById('chat-list');
  if (!chatList) return;

  try {
    let conversations;
    if (DEMO_MODE) {
      conversations = CHAT_CONTACTS;
    } else {
      const result = await apiClient.getConversations();
      conversations = result.conversations;
    }

    chatList.innerHTML = conversations.map(chat => `
      <div class="chat-item ${chat.unread > 0 ? 'unread' : ''}" onclick="openChat(${chat.id}, '${chat.name}')">
        <div class="chat-avatar">${chat.initials}</div>
        <div class="chat-info">
          <div class="chat-name">${chat.name}</div>
          <div class="chat-preview">${chat.lastMessage}</div>
        </div>
        <div class="chat-meta">
          <div class="chat-time">${chat.time}</div>
          ${chat.unread > 0 ? `<div class="chat-badge">${chat.unread}</div>` : ''}
        </div>
      </div>
    `).join('');
  } catch (error) {
    chatList.innerHTML = CHAT_CONTACTS.map(chat => `
      <div class="chat-item ${chat.unread > 0 ? 'unread' : ''}" onclick="openChat(${chat.id}, '${chat.name}')">
        <div class="chat-avatar">${chat.initials}</div>
        <div class="chat-info">
          <div class="chat-name">${chat.name}</div>
          <div class="chat-preview">${chat.lastMessage}</div>
        </div>
        <div class="chat-meta">
          <div class="chat-time">${chat.time}</div>
          ${chat.unread > 0 ? `<div class="chat-badge">${chat.unread}</div>` : ''}
        </div>
      </div>
    `).join('');
  }
}

async function openChat(chatId, name) {
  AppState.activeChatId = chatId;
  
  const chatHeader = document.getElementById('chat-header');
  const chatMessages = document.getElementById('chat-messages');
  
  if (chatHeader) chatHeader.innerHTML = `<h3>${name}</h3><span class="online-dot"></span>`;
  
  // Load messages
  try {
    let messages;
    if (DEMO_MODE) {
      messages = SAMPLE_MESSAGES[chatId] || [];
    } else {
      const result = await apiClient.getMessages(chatId);
      messages = result.conversation?.messages || [];
    }
    
    AppState.chatMessages[chatId] = messages;
    
    if (chatMessages) {
      chatMessages.innerHTML = messages.map(msg => `
        <div class="message ${msg.sender === 'me' ? 'sent' : 'received'}">
          <div class="message-text">${msg.text}</div>
          <div class="message-time">${msg.time}</div>
        </div>
      `).join('');
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }
  } catch (error) {
    console.error('Load messages error:', error);
    const messages = SAMPLE_MESSAGES[chatId] || [];
    AppState.chatMessages[chatId] = messages;
    if (chatMessages) {
      chatMessages.innerHTML = messages.map(msg => `
        <div class="message ${msg.sender === 'me' ? 'sent' : 'received'}">
          <div class="message-text">${msg.text}</div>
          <div class="message-time">${msg.time}</div>
        </div>
      `).join('');
    }
  }
}

async function handleSendMessage(e) {
  e.preventDefault();
  const input = e.target.querySelector('input');
  const text = input.value.trim();
  const chatId = AppState.activeChatId;
  
  if (!text || !chatId) return;
  
  try {
    if (DEMO_MODE) {
      const newMessage = { id: Date.now(), sender: 'me', text, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
      AppState.chatMessages[chatId] = [...(AppState.chatMessages[chatId] || []), newMessage];
      
      const chatMessages = document.getElementById('chat-messages');
      chatMessages.innerHTML += `
        <div class="message sent">
          <div class="message-text">${text}</div>
          <div class="message-time">${newMessage.time}</div>
        </div>
      `;
      chatMessages.scrollTop = chatMessages.scrollHeight;
    } else {
      // Find receiver ID from conversations
      const conversations = await apiClient.getConversations();
      const conversation = conversations.conversations.find(c => c.otherUser?.id);
      if (conversation) {
        await apiClient.sendMessage(conversation.otherUser.id, text);
      }
    }
    
    input.value = '';
  } catch (error) {
    showToast(error.message, 'error');
  }
}

// ============================================================
// SEARCH
// ============================================================
async function handleSearch(e) {
  const query = e.target.value.trim();
  if (query.length < 2) return;
  
  const searchResults = document.getElementById('search-results');
  if (!searchResults) return;
  
  searchResults.innerHTML = '<div class="loading">Searching...</div>';
  
  try {
    let results;
    if (DEMO_MODE) {
      // Demo search
      results = {
        users: NETWORK_PEOPLE.filter(p => p.name.toLowerCase().includes(query.toLowerCase())),
        companies: [],
        posts: SAMPLE_POSTS.filter(p => p.content.toLowerCase().includes(query.toLowerCase())),
        rfqs: []
      };
    } else {
      results = await apiClient.search(query);
    }
    
    renderSearchResults(results);
  } catch (error) {
    console.error('Search error:', error);
  }
}

function renderSearchResults(results) {
  const searchResults = document.getElementById('search-results');
  if (!searchResults) return;
  
  let html = '';
  
  if (results.users?.length > 0) {
    html += '<div class="result-section"><h4>People</h4>';
    html += results.users.slice(0, 5).map(u => `
      <div class="result-item" onclick="viewProfile(${u.id})">
        <div class="result-avatar">${u.initials || (u.firstName?.[0] + u.lastName?.[0])}</div>
        <div class="result-info">
          <div class="result-name">${u.name || (u.firstName + ' ' + u.lastName)}</div>
          <div class="result-meta">${u.title} · ${u.company}</div>
        </div>
      </div>
    `).join('');
    html += '</div>';
  }
  
  if (results.companies?.length > 0) {
    html += '<div class="result-section"><h4>Companies</h4>';
    html += results.companies.slice(0, 5).map(c => `
      <div class="result-item" onclick="viewCompany('${c.slug}')">
        <div class="result-avatar">${c.name[0]}</div>
        <div class="result-info">
          <div class="result-name">${c.name}</div>
          <div class="result-meta">${c.industry}</div>
        </div>
      </div>
    `).join('');
    html += '</div>';
  }
  
  if (results.posts?.length > 0) {
    html += '<div class="result-section"><h4>Posts</h4>';
    html += results.posts.slice(0, 3).map(p => `
      <div class="result-item" onclick="viewPost(${p.id})">
        <div class="result-info">
          <div class="result-name">${p.authorName}</div>
          <div class="result-meta">${p.content.substring(0, 80)}...</div>
        </div>
      </div>
    `).join('');
    html += '</div>';
  }
  
  searchResults.innerHTML = html || '<div class="empty-state">No results found</div>';
}

// ============================================================
// DEALS / RFQ
// ============================================================
async function loadDeals() {
  const dealsList = document.getElementById('deals-list');
  if (!dealsList) return;

  try {
    let rfqs;
    if (DEMO_MODE) {
      rfqs = RFQ_SAMPLE;
    } else {
      const result = await apiClient.getRFQs('open');
      rfqs = result.rfqs;
    }

    dealsList.innerHTML = rfqs.map(rfq => `
      <div class="deal-card">
        <div class="deal-header">
          <h4>${rfq.title}</h4>
          <span class="deal-status ${rfq.status}">${rfq.status}</span>
        </div>
        <div class="deal-meta">
          <span>📦 ${rfq.quantity}</span>
          <span>🏭 ${rfq.category}</span>
          <span>📍 ${rfq.location}</span>
        </div>
        <div class="deal-company">${rfq.company}</div>
        <div class="deal-time">Posted ${rfq.posted}</div>
        <button class="quote-btn" onclick="showQuoteModal('${rfq.id}')">Submit Quote</button>
      </div>
    `).join('');
  } catch (error) {
    console.error('Load deals error:', error);
    dealsList.innerHTML = RFQ_SAMPLE.map(rfq => `
      <div class="deal-card">
        <div class="deal-header">
          <h4>${rfq.title}</h4>
          <span class="deal-status ${rfq.status}">${rfq.status}</span>
        </div>
        <div class="deal-meta">
          <span>📦 ${rfq.quantity}</span>
          <span>🏭 ${rfq.category}</span>
          <span>📍 ${rfq.location}</span>
        </div>
        <div class="deal-company">${rfq.company}</div>
        <div class="deal-time">Posted ${rfq.posted}</div>
        <button class="quote-btn" onclick="showQuoteModal('${rfq.id}')">Submit Quote</button>
      </div>
    `).join('');
  }
}

// ============================================================
// MAP (Real integration would use Mapbox/Google Maps SDK)
// ============================================================
function initMap() {
  const mapContainer = document.getElementById('map-container');
  if (!mapContainer) return;
  
  // Demo map placeholder - in production, use Mapbox or Google Maps
  mapContainer.innerHTML = `
    <div class="map-placeholder">
      <h3>🗺️ Business Map</h3>
      <p>Interactive map showing verified manufacturers worldwide</p>
      <p class="map-note">Connect your Mapbox or Google Maps API key to enable</p>
      <div class="map-grid-demo">
        ${NETWORK_PEOPLE.map((p, i) => `
          <div class="map-pin" style="top: ${20 + (i * 5)}%; left: ${30 + (i * 7)}%" title="${p.name} - ${p.location}">
            ${p.initials}
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// ============================================================
// ANALYTICS
// ============================================================
async function loadAnalytics() {
  const analyticsContainer = document.getElementById('analytics-container');
  if (!analyticsContainer) return;

  try {
    let analytics;
    if (DEMO_MODE) {
      analytics = {
        profileViews: { total: 248, last7Days: 42, last30Days: 156 },
        postImpressions: { total: 1420, last7Days: 234, last30Days: 890 },
        engagement: { totalLikes: 567, totalComments: 89, totalShares: 34, connections: 512 }
      };
    } else {
      analytics = await apiClient.getAnalytics();
    }

    analyticsContainer.innerHTML = `
      <div class="analytics-grid">
        <div class="analytics-card">
          <h4>Profile Views</h4>
          <div class="analytics-number">${analytics.profileViews?.total || 0}</div>
          <div class="analytics-change">+${analytics.profileViews?.last7Days || 0} this week</div>
        </div>
        <div class="analytics-card">
          <h4>Post Impressions</h4>
          <div class="analytics-number">${analytics.postImpressions?.total || 0}</div>
          <div class="analytics-change">+${analytics.postImpressions?.last7Days || 0} this week</div>
        </div>
        <div class="analytics-card">
          <h4>Total Engagements</h4>
          <div class="analytics-number">${(analytics.engagement?.totalLikes || 0) + (analytics.engagement?.totalComments || 0) + (analytics.engagement?.totalShares || 0)}</div>
          <div class="analytics-change">Likes, Comments, Shares</div>
        </div>
        <div class="analytics-card">
          <h4>Connections</h4>
          <div class="analytics-number">${analytics.engagement?.connections || 0}</div>
          <div class="analytics-change">Network size</div>
        </div>
      </div>
    `;
  } catch (error) {
    console.error('Analytics error:', error);
    analyticsContainer.innerHTML = '<div class="error">Failed to load analytics</div>';
  }
}

// ============================================================
// AI ASSISTANT
// ============================================================
async function handleAIMessage(e) {
  e.preventDefault();
  const input = document.getElementById('ai-input');
  const message = input.value.trim();
  if (!message) return;
  
  const chatContainer = document.getElementById('ai-chat');
  chatContainer.innerHTML += `<div class="ai-message user">${message}</div>`;
  input.value = '';
  
  chatContainer.innerHTML += '<div class="ai-message bot typing">Thinking...</div>';
  
  try {
    let response;
    if (DEMO_MODE) {
      response = await new Promise(resolve => setTimeout(() => resolve({
        response: "I'm your AI assistant. In demo mode, I'm here to help you with partner matching, RFQ drafting, and market insights. Connect your Anthropic API key to enable full AI capabilities!"
      }), 1000));
    } else {
      response = await apiClient.chatWithAI(message);
    }
    
    chatContainer.innerHTML = chatContainer.innerHTML.replace('<div class="ai-message bot typing">Thinking...</div>', '');
    chatContainer.innerHTML += `<div class="ai-message bot">${response.response}</div>`;
    chatContainer.scrollTop = chatContainer.scrollHeight;
  } catch (error) {
    console.error('AI error:', error);
    chatContainer.innerHTML = chatContainer.innerHTML.replace('<div class="ai-message bot typing">Thinking...</div>', '');
    chatContainer.innerHTML += '<div class="ai-message bot error">Sorry, I encountered an error. Please try again.</div>';
  }
}

// Toggle AI Widget
function toggleAI() {
  const panel = document.getElementById('ai-panel');
  if (panel) {
    panel.classList.toggle('open');
  }
}

// ============================================================
// SUBSCRIPTION / PAYMENTS
// ============================================================
async function loadPlans() {
  const plansContainer = document.getElementById('plans-container');
  if (!plansContainer) return;

  try {
    let plans;
    if (DEMO_MODE) {
      plans = [
        { id: 'free', name: 'Free', price: 0, features: ['Basic profile', '50 connections', '5 RFQs/month'] },
        { id: 'starter', name: 'Starter', price: 49, features: ['Enhanced profile', 'Unlimited connections', 'Unlimited RFQs', 'Basic analytics'] },
        { id: 'business', name: 'Business', price: 149, features: ['Verified badge', 'AI Assistant', 'Advanced analytics', 'Priority support', 'API access'] }
      ];
    } else {
      const result = await apiClient.getPlans();
      plans = result.plans;
    }

    plansContainer.innerHTML = plans.map(plan => `
      <div class="plan-card ${plan.id === 'starter' ? 'popular' : ''}">
        ${plan.id === 'starter' ? '<div class="popular-badge">Most Popular</div>' : ''}
        <h3>${plan.name}</h3>
        <div class="plan-price">$${plan.price}<span>/month</span></div>
        <ul class="plan-features">
          ${plan.features.map(f => `<li>✓ ${f}</li>`).join('')}
        </ul>
        <button class="plan-btn" onclick="handleUpgrade('${plan.id}')">
          ${plan.price === 0 ? 'Current Plan' : 'Upgrade'}
        </button>
      </div>
    `).join('');
  } catch (error) {
    console.error('Load plans error:', error);
  }
}

async function handleUpgrade(planId) {
  if (planId === 'free') return;
  
  try {
    if (DEMO_MODE) {
      showToast(`In demo mode. In production, this would open Stripe checkout for ${planId} plan.`);
    } else {
      const result = await apiClient.createCheckoutSession(planId);
      window.location.href = result.url;
    }
  } catch (error) {
    showToast(error.message, 'error');
  }
}

// ============================================================
// NOTIFICATIONS
// ============================================================
async function loadNotifications() {
  const notifList = document.getElementById('notif-list');
  if (!notifList) return;

  try {
    let notifications;
    if (DEMO_MODE) {
      notifications = [
        { id: 1, type: 'connection', title: 'New connection request', message: 'Rajesh Kumar wants to connect', time: '2 hours ago', read: false },
        { id: 2, type: 'quote', title: 'New quote received', message: 'Wei Zhang submitted a quote for your RFQ', time: '5 hours ago', read: false },
        { id: 3, type: 'message', title: 'New message', message: 'Priya Sharma sent you a message', time: '1 day ago', read: true },
      ];
    } else {
      const result = await apiClient.getNotifications(1);
      notifications = result.notifications;
      AppState.unreadCount = result.unreadCount;
    }

    notifList.innerHTML = notifications.map(n => `
      <div class="notif-item ${n.read ? '' : 'unread'}" onclick="handleNotifClick(${n.id})">
        <div class="notif-icon">${getNotifIcon(n.type)}</div>
        <div class="notif-content">
          <div class="notif-title">${n.title}</div>
          <div class="notif-message">${n.message}</div>
          <div class="notif-time">${n.time || new Date(n.createdAt).toLocaleDateString()}</div>
        </div>
      </div>
    `).join('');

    // Update badge
    const badge = document.querySelector('#nav-notifications .badge');
    if (badge && AppState.unreadCount > 0) {
      badge.textContent = AppState.unreadCount;
    }
  } catch (error) {
    console.error('Load notifications error:', error);
  }
}

function getNotifIcon(type) {
  const icons = { connection: '🤝', quote: '💰', message: '💬', post: '📝', system: '⚙️' };
  return icons[type] || '🔔';
}

// ============================================================
// NAVIGATION
// ============================================================
function navigate(page) {
  AppState.currentPage = page;
  
  // Update nav
  document.querySelectorAll('.nav-link').forEach(link => link.classList.remove('active'));
  const navLink = document.getElementById(`nav-${page}`);
  if (navLink) navLink.classList.add('active');
  
  // Show/hide pages
  document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
  const pageElement = document.getElementById(page + '-page');
  if (pageElement) pageElement.style.display = 'block';
  
  // Load page data
  switch (page) {
    case 'feed':
      loadPosts();
      break;
    case 'network':
      loadNetwork();
      break;
    case 'messages':
      loadConversations();
      break;
    case 'notifications':
      loadNotifications();
      break;
    case 'map':
      initMap();
      break;
    case 'deals':
      loadDeals();
      break;
    case 'analytics':
      loadAnalytics();
      break;
    case 'subscription':
      loadPlans();
      break;
  }
  
  // Mobile menu
  if (window.innerWidth <= 768) {
    document.getElementById('mobile-menu')?.classList.remove('active');
  }
}

function showPage(page) {
  document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
  document.querySelectorAll('.nav-link').forEach(link => link.classList.remove('active'));
  
  const pageElement = document.getElementById(`${page}-page`);
  if (pageElement) pageElement.style.display = 'block';
  
  const navLink = document.getElementById(`nav-${page}`);
  if (navLink) navLink.classList.add('active');
  
  AppState.currentPage = page;
  navigate(page);
}

// ============================================================
// MODALS
// ============================================================
function showModal(modalId) {
  document.getElementById(modalId)?.classList.add('active');
  document.body.style.overflow = 'hidden';
}

function closeModal(modalId) {
  document.getElementById(modalId)?.classList.remove('active');
  document.body.style.overflow = '';
}

// ============================================================
// TOAST NOTIFICATIONS
// ============================================================
function showToast(message, type = 'success') {
  const toast = document.createElement('div');
    toast.className = 'toast ' + type;
  toast.textContent = message;
  document.body.appendChild(toast);
  
  setTimeout(() => toast.classList.add('show'), 10);
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// ============================================================
// INITIALIZATION
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  // Check for existing session
  const token = localStorage.getItem('briznect_token');
  if (token) {
    if (DEMO_MODE) {
      AppState.currentUser = SAMPLE_USERS[0];
      AppState.isOnline = true;
      showPage('feed');
    } else {
      apiClient.getMe()
        .then(user => {
          AppState.currentUser = user;
          AppState.isOnline = true;
          showPage('feed');
        })
        .catch(() => {
          localStorage.removeItem('briznect_token');
          showPage('landing');
        });
    }
  }
  
  // Global search handler
  const searchInput = document.getElementById('global-search');
  if (searchInput) {
    searchInput.addEventListener('input', debounce(handleSearch, 300));
  }
  
  // Form handlers
  const loginForm = document.getElementById('login-form');
  if (loginForm) loginForm.addEventListener('submit', handleLogin);
  
  const registerForm = document.getElementById('register-form');
  if (registerForm) registerForm.addEventListener('submit', handleRegister);
  
  const createPostForm = document.getElementById('create-post-form');
  if (createPostForm) createPostForm.addEventListener('submit', handleCreatePost);
  
  const sendMessageForm = document.getElementById('send-message-form');
  if (sendMessageForm) sendMessageForm.addEventListener('submit', handleSendMessage);
  
  const aiForm = document.getElementById('ai-form');
  if (aiForm) aiForm.addEventListener('submit', handleAIMessage);
  
  // Logout button
  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);
  
  // Feed filter buttons
  document.querySelectorAll('.feed-filter button').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.feed-filter button').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      loadPosts(e.target.dataset.filter);
    });
  });
  
  // Mobile menu toggle
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  if (mobileMenuBtn) {
    mobileMenuBtn.addEventListener('click', () => {
      document.getElementById('mobile-menu')?.classList.toggle('active');
    });
  }
  
  // Close modals on backdrop click
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(modal.id);
    });
  });
});

// Utility: Debounce
function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

// Export for use in inline handlers
window.navigate = navigate;
window.handleConnect = handleConnect;
window.handleLike = handleLike;
window.handleUpgrade = handleUpgrade;
window.openChat = openChat;
window.showModal = showModal;
window.closeModal = closeModal;
window.showToast = showToast;
