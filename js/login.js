// js/login.js - Split bundle for Login Gateway
// js/index.js
// Jabegu Niwas Rent Management Portal - Full-Stack Frontend Engine

const isLocalStatic = typeof window !== 'undefined' && window.location && (
  window.location.origin.startsWith('file') ||
  window.location.port === '5500' ||
  window.location.port === '5501' ||
  window.location.port === '5173' ||
  window.location.port === '8080' ||
  window.location.port === '8000'
);

const API_BASE_URL = (typeof window !== 'undefined' && window.location && window.location.origin && !window.location.origin.startsWith('file'))
  ? (isLocalStatic ? 'https://api.ningsangjabegu.com.np' : window.location.origin)
  : 'https://api.ningsangjabegu.com.np';

const API_BASE = (typeof window !== 'undefined' && window.location && window.location.origin && !window.location.origin.startsWith('file'))
  ? (isLocalStatic ? 'https://api.ningsangjabegu.com.np/api/jabegu-rent-portal' : `${window.location.origin}/api/jabegu-rent-portal`)
  : 'https://api.ningsangjabegu.com.np/api/jabegu-rent-portal';


// ==========================================
// ०. इन-मेमोरी अथेन्टिकेसन भण्डारण (In-Memory Auth Storage)
// ==========================================
const AuthMemory = (function () {
  let inMemoryToken = null;
  let inMemorySession = null;

  function readStoredToken() {
    try {
      if (typeof sessionStorage !== 'undefined') {
        const t = sessionStorage.getItem('__jabegu_jwt_token__') || sessionStorage.getItem('__jabegu_jwt_handoff__');
        if (t) return t;
      }
    } catch (_) {}
    return null;
  }

  inMemoryToken = readStoredToken();

  return {
    setToken: function (token) {
      inMemoryToken = token || null;
      try {
        if (typeof sessionStorage !== 'undefined') {
          if (token) {
            sessionStorage.setItem('__jabegu_jwt_token__', token);
          } else {
            sessionStorage.removeItem('__jabegu_jwt_token__');
            sessionStorage.removeItem('__jabegu_jwt_handoff__');
          }
        }
      } catch (_) {}
    },
    getToken: function () {
      if (!inMemoryToken) {
        inMemoryToken = readStoredToken();
      }
      return inMemoryToken;
    },
    setSession: function (session) {
      inMemorySession = session ? { ...session } : null;
      if (inMemorySession && inMemorySession.token) {
        this.setToken(inMemorySession.token);
        delete inMemorySession.token; // Keep sensitive JWT out of general session representation
      }
    },
    getSession: function () {
      return inMemorySession;
    },
    getUsername: function () {
      if (inMemorySession && inMemorySession.username) {
        return (inMemorySession.username || '').trim().toLowerCase();
      }
      try {
        const legacyUser = localStorage.getItem('username');
        if (legacyUser) return legacyUser.trim().toLowerCase();
      } catch (_) {}
      return null;
    },
    getRole: function () {
      if (inMemorySession && inMemorySession.role) {
        return inMemorySession.role;
      }
      try {
        const legacyRole = localStorage.getItem('role');
        if (legacyRole) return legacyRole;
      } catch (_) {}
      return null;
    },
    clear: function () {
      inMemoryToken = null;
      inMemorySession = null;
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.removeItem('__jabegu_jwt_token__');
          sessionStorage.removeItem('__jabegu_jwt_handoff__');
        }
      } catch (_) {}
    }
  };
})();

// Defensively strip sensitive password and hash fields from response objects client-side
function sanitizeData(data) {
  if (!data || typeof data !== 'object') return data;
  if (Array.isArray(data)) {
    return data.map(sanitizeData);
  }
  const clean = {};
  for (const [k, v] of Object.entries(data)) {
    if (k === 'password_hash' || k === 'passwordHash' || k === 'hash' || (k === 'password' && typeof v === 'string' && v.startsWith('$2'))) {
      continue;
    }
    clean[k] = sanitizeData(v);
  }
  return clean;
}

// Universal API Fetcher with automatic JWT injection, 401 redirect, 403, 429, and 400 validation parsing
async function apiFetch(endpoint, options = {}) {
  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint.startsWith('/') ? endpoint : '/' + endpoint}`;
  const headers = { ...(options.headers || {}) };

  const token = AuthMemory.getToken();
  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (options.body && typeof options.body === 'string' && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  let res;
  try {
    res = await fetch(url, { ...options, headers });
  } catch (netErr) {
    throw new Error('नेटवर्क सम्पर्क हुन सकेन। कृपया इन्टरनेट जडान जाँच गर्नुहोस्। (Network connection failed)');
  }

  let data = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json().catch(() => ({}));
  } else {
    const text = await res.text().catch(() => '');
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = { message: text };
    }
  }

  // Strip password_hash from any returned data defensively
  data = sanitizeData(data);

  // 1. Handle 401 Unauthorized (Expired or invalid JWT)
  if (res.status === 401) {
    const isLoginReq = endpoint && endpoint.includes('/auth/login');
    const isTokenExpired = data && (data.code === 'TOKEN_EXPIRED' || (data.error && data.error.includes('expired')) || (data.message && data.message.includes('expired')));

    // Only clear session and redirect if not a login request AND token is explicitly expired or active session is past expiry
    let shouldRedirect = false;
    if (!isLoginReq) {
      const activeSession = (typeof SessionManager !== 'undefined' && typeof SessionManager.getActiveSession === 'function')
        ? SessionManager.getActiveSession()
        : null;
      const isPastExpiry = !activeSession || (activeSession.expiresAt && Date.now() > activeSession.expiresAt);
      if (isTokenExpired || isPastExpiry) {
        shouldRedirect = true;
      }
    }

    if (shouldRedirect) {
      AuthMemory.clear();
      if (typeof SessionManager !== 'undefined' && typeof SessionManager.destroySession === 'function') {
        SessionManager.destroySession();
      }
      if (typeof window !== 'undefined' && window.location && !window.location.pathname.endsWith('index.html') && window.location.pathname !== '/') {
        window.location.href = 'index.html?reason=session_expired';
      }
    }

    const msg = isTokenExpired
      ? 'तपाईंको सेसन समाप्त भएको छ। कृपया पुनः लगइन गर्नुहोस्। (Session expired. Please log in again.)'
      : (data && (data.error || data.message)) || 'प्रमाणिकरण असफल भयो। कृपया पुनः लगइन गर्नुहोस्। (Authentication failed)';

    const err = new Error(msg);
    err.status = 401;
    err.code = data && data.code ? data.code : (isTokenExpired ? 'TOKEN_EXPIRED' : 'UNAUTHORIZED');
    throw err;
  }

  // 2. Handle 403 Forbidden
  if (res.status === 403) {
    if (data.disabled === true || (data.error && data.error.toLowerCase().includes('disabled')) || (data.message && data.message.toLowerCase().includes('disabled')) || (data.message && data.message.includes('निष्क्रीय'))) {
      const err = new Error(data.message || data.error || 'तपाईंको खाता घरधनीद्वारा निष्क्रीय गरिएको छ। कृपया प्रशासनसँग सम्पर्क गर्नुहोस्।');
      err.isDisabledAccount = true;
      err.status = 403;
      throw err;
    }
    const errMsg = 'तपाईंलाई यो कार्य गर्ने अनुमति छैन (Not authorized for this action)';
    const err = new Error(errMsg);
    err.status = 403;
    err.code = data && data.code ? data.code : 'FORBIDDEN';
    throw err;
  }

  // 3. Handle 429 Rate Limit
  if (res.status === 429) {
    const retryMinutes = (data && data.retryAfterMinutes) || 15;
    const msg = `धेरै प्रयासहरू भए। कृपया ${retryMinutes} मिनेटपछि पुनः प्रयास गर्नुहोस्। (Too many attempts. Please try again in a moment.)`;
    const err = new Error(msg);
    err.status = 429;
    err.code = 'TOO_MANY_REQUESTS';
    err.retryAfterMinutes = retryMinutes;
    throw err;
  }

  // 4. Handle 400 Bad Request / Validation Failure
  if (res.status === 400) {
    let msg = (data && (data.error || data.message)) || 'अनुरोध अमान्य भयो (Bad Request)';
    if (data && Array.isArray(data.details) && data.details.length > 0) {
      const fieldMsgs = data.details.map(d => {
        const path = (d.path && d.path.length) ? d.path.join('.') + ': ' : '';
        return `${path}${d.message}`;
      }).join('; ');
      msg = `${msg}: ${fieldMsgs}`;
    } else if (data && data.fields && typeof data.fields === 'object') {
      const fieldMsgs = Object.entries(data.fields).map(([f, m]) => `${f}: ${m}`).join('; ');
      msg = `${msg}: ${fieldMsgs}`;
    }
    const err = new Error(msg);
    err.status = 400;
    err.details = data.details || null;
    err.fields = data.fields || null;
    throw err;
  }

  // Other non-ok statuses
  if (!res.ok || (data && data.success === false)) {
    const errMsg = (data && (data.error || data.message)) || `अनुरोध असफल भयो (Status: ${res.status})`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  return data;
}

// ==========================================
// ०. सुरक्षित सेसन प्रबन्धक (Unique Season/Session Slug Engine)
// ==========================================
class SessionManager {
  static SESSION_STORAGE_KEY = 'jabegu_active_sessions_v1';
  static CURRENT_SLUG_KEY = 'jabegu_current_sess_slug';

  // Generate unique slug for each session/season
  static generateSlug(username, role) {
    const timestamp = Date.now().toString(36);
    const randomHex = Math.random().toString(36).substring(2, 10);
    const seasonPrefix = 'season_' + new Date().getFullYear();
    return `sess_${seasonPrefix}_${randomHex}_${timestamp}`;
  }

  static createSession(userData) {
    const username = (userData.username || 'aanayas').trim().toLowerCase();
    const role = userData.role || (username === 'admin' ? 'owner' : 'rentee');
    const name = userData.name || userData.fullName || (username === 'admin' ? 'Devendra Kumar Jabegu' : username);
    const slug = this.generateSlug(username, role);

    const sessionObj = {
      slug: slug,
      username: username,
      name: name,
      fullName: name,
      role: role,
      user: {
        username: username,
        role: role,
        name: name,
        fullName: name,
        phone: userData.phone || '९८०६०६०६६३'
      },
      // Note: JWT token is stored strictly in AuthMemory (in-memory) to prevent XSS exposure
      createdAt: Date.now(),
      expiresAt: Date.now() + 15 * 60 * 1000 // 15 min JWT lifetime
    };

    const sessions = this.getAllSessions();
    sessions[slug] = sessionObj;
    localStorage.setItem(this.SESSION_STORAGE_KEY, JSON.stringify(sessions));
    sessionStorage.setItem(this.CURRENT_SLUG_KEY, slug);
    localStorage.setItem(this.CURRENT_SLUG_KEY, slug);

    // Keep active user display caches synced (non-sensitive profile information)
    localStorage.setItem('user_session', JSON.stringify(sessionObj));
    localStorage.setItem('currentUser', JSON.stringify(sessionObj));
    localStorage.setItem('username', sessionObj.username);
    localStorage.setItem('name', sessionObj.name);
    localStorage.setItem('role', sessionObj.role);

    return slug;
  }

  static getAllSessions() {
    try {
      return JSON.parse(localStorage.getItem(this.SESSION_STORAGE_KEY)) || {};
    } catch {
      return {};
    }
  }

  static getSessionBySlug(slug) {
    if (!slug) return null;
    const sessions = this.getAllSessions();
    const sess = sessions[slug];
    if (!sess) return null;

    // Check expiration
    if (sess.expiresAt && Date.now() > sess.expiresAt) {
      delete sessions[slug];
      localStorage.setItem(this.SESSION_STORAGE_KEY, JSON.stringify(sessions));
      return null;
    }
    return sess;
  }

  static getCurrentSession() {
    return this.getActiveSession();
  }

  /**
   * Returns active session object: { username, role, name, fullName, user, slug }
   */
  static getActiveSession() {
    // Attempt 1: Look up session by URL slug
    try {
      const params = new URLSearchParams(window.location.search);
      const urlSlug = params.get('sess') || params.get('session');
      if (urlSlug) {
        const sess = this.getSessionBySlug(urlSlug);
        if (sess) {
          sessionStorage.setItem(this.CURRENT_SLUG_KEY, urlSlug);
          return this.formatSessionObject(sess);
        }
      }
    } catch (e) {
      console.warn('URL session lookup error:', e);
    }

    // Attempt 2: Look up session by stored slug in sessionStorage / localStorage
    try {
      const storedSlug = sessionStorage.getItem(this.CURRENT_SLUG_KEY) || localStorage.getItem(this.CURRENT_SLUG_KEY);
      if (storedSlug) {
        const sess = this.getSessionBySlug(storedSlug);
        if (sess) return this.formatSessionObject(sess);
      }
    } catch (e) {
      console.warn('Stored slug session lookup error:', e);
    }

    // Safe fallback 1: parse 'user_session' in localStorage
    try {
      const userSessionRaw = localStorage.getItem('user_session');
      if (userSessionRaw) {
        const parsed = JSON.parse(userSessionRaw);
        if (parsed && (parsed.username || parsed.name)) {
          return this.formatSessionObject(parsed);
        }
      }
    } catch (e) {
      console.warn('user_session fallback parse failed:', e);
    }

    // Safe fallback 2: parse 'currentUser' in localStorage
    try {
      const currentUserRaw = localStorage.getItem('currentUser');
      if (currentUserRaw) {
        const parsed = JSON.parse(currentUserRaw);
        if (parsed && (parsed.username || parsed.name)) {
          return this.formatSessionObject(parsed);
        }
      }
    } catch (e) {
      console.warn('currentUser fallback parse failed:', e);
    }

    // Safe fallback 3: reading legacy plain key-values from localStorage
    try {
      const legacyUser = localStorage.getItem('username');
      const legacyRole = localStorage.getItem('role');
      const legacyName = localStorage.getItem('name');
      if (legacyUser) {
        const fallbackObj = {
          username: legacyUser,
          role: legacyRole || (legacyUser === 'admin' ? 'owner' : 'rentee'),
          name: legacyName || legacyUser
        };
        return this.formatSessionObject(fallbackObj);
      }
    } catch (e) {
      console.warn('localStorage legacy fallback failed:', e);
    }

    return null;
  }

  static formatSessionObject(raw) {
    if (!raw) return null;
    const username = (raw.username || (raw.user && raw.user.username) || raw.name || '').trim().toLowerCase();
    const role = raw.role || (raw.user && raw.user.role) || (username === 'admin' ? 'owner' : 'rentee');
    const name = raw.name || raw.fullName || (raw.user && (raw.user.fullName || raw.user.name)) || username;
    const slug = raw.slug || '';
    const phone = raw.phone || (raw.user && raw.user.phone) || '९८०६०६०६६३';

    return {
      username,
      role,
      name,
      fullName: name,
      user: {
        username,
        role,
        name,
        fullName: name,
        phone
      },
      slug
    };
  }

  static destroySession() {
    AuthMemory.clear();
    try {
      const slug = sessionStorage.getItem(this.CURRENT_SLUG_KEY) || localStorage.getItem(this.CURRENT_SLUG_KEY);
      if (slug) {
        const sessions = this.getAllSessions();
        delete sessions[slug];
        localStorage.setItem(this.SESSION_STORAGE_KEY, JSON.stringify(sessions));
      }
      sessionStorage.removeItem(this.CURRENT_SLUG_KEY);
      localStorage.removeItem(this.CURRENT_SLUG_KEY);
      localStorage.removeItem('user_session');
      localStorage.removeItem('currentUser');
      localStorage.removeItem('username');
      localStorage.removeItem('role');
      localStorage.removeItem('name');
    } catch (e) {
      console.warn('Session destruction error:', e);
    }
  }
}

// Global browser window exposure
window.SessionManager = SessionManager;
window.AuthMemory = AuthMemory;

// ==========================================
// ०. API Gateway Client Interface (Hardened Backend)
// ==========================================
const ApiService = {
  // 1. Authentication
  login: async function (username, password) {
    const data = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    return data;
  },

  // 2. Admin Operations
  // A. Fetch Dashboard Overview
  getDashboardOverview: async function () {
    return apiFetch('/admin/dashboard-overview');
  },

  // B. Fetch All Tenants
  getTenants: async function () {
    const data = await apiFetch('/admin/tenants');
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.tenants)) return data.tenants;
    return [];
  },

  // C. Create Tenant
  createTenant: async function (tenantData) {
    try {
      return await apiFetch('/admin/create-tenant', {
        method: 'POST',
        body: JSON.stringify(tenantData)
      });
    } catch (err) {
      if (err && err.status === 404) {
        return await apiFetch('/admin/register-tenant', {
          method: 'POST',
          body: JSON.stringify(tenantData)
        });
      }
      throw err;
    }
  },

  // C.1. Edit / Update Tenant Details
  editTenant: async function (tenantData) {
    try {
      return await apiFetch('/admin/edit-tenant', {
        method: 'POST',
        body: JSON.stringify(tenantData)
      });
    } catch (err) {
      if (err && err.status === 404) {
        return await apiFetch('/admin/update-tenant', {
          method: 'POST',
          body: JSON.stringify(tenantData)
        });
      }
      throw err;
    }
  },

  // C.2. Fetch Specific Tenant Profile
  getTenantProfile: async function (username) {
    const authRole = AuthMemory.getRole();
    const authUser = AuthMemory.getUsername();
    // Rentee can only request their own profile; owner can specify username
    const target = (authRole === 'owner' && username) ? username : authUser;
    if (!target) return null;
    let data = await apiFetch(`/rentee/profile/${encodeURIComponent(target)}`).catch(() => null);
    if (!data && authRole === 'owner') {
      data = await apiFetch(`/admin/tenant/${encodeURIComponent(target)}`).catch(() => null);
    }
    if (!data) return null;
    return data.tenant || data;
  },

  // D. Generate Monthly Bill
  generateBill: async function (billData) {
    return apiFetch('/admin/generate-bill', {
      method: 'POST',
      body: JSON.stringify(billData)
    });
  },

  // E. Verify Payment (Approve / Reject)
  verifyPayment: async function (billId, isApproved) {
    return apiFetch('/admin/verify-payment', {
      method: 'POST',
      body: JSON.stringify({ billId, isApproved })
    });
  },

  // F. House Rules (Get & Update)
  getHouseRules: async function () {
    const data = await apiFetch('/admin/house-rules');
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.rules)) return data.rules;
    return [];
  },

  updateHouseRules: async function (rules) {
    return apiFetch('/admin/update-house-rules', {
      method: 'POST',
      body: JSON.stringify({ rules })
    });
  },

  // G. Change Admin Password
  changePassword: async function (currentPassword, newPassword) {
    const payload = newPassword ? { newPassword } : { newPassword: currentPassword };
    return apiFetch('/admin/change-password', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  // H. Admin Reset Tenant Password
  resetTenantPassword: async function (tenantUsername, newPassword) {
    return apiFetch('/admin/reset-tenant-password', {
      method: 'POST',
      body: JSON.stringify({ tenantUsername, newPassword })
    });
  },

  // I. Toggle Tenant Status (सक्रिय / निष्क्रीय)
  toggleTenantStatus: async function (username, status) {
    return apiFetch('/admin/toggle-tenant-status', {
      method: 'POST',
      body: JSON.stringify({ username, status })
    });
  },

  // J. Profile Requests Approval Queue
  getProfileRequests: async function () {
    try {
      const data = await apiFetch('/admin/profile-requests');
      if (Array.isArray(data)) return data;
      if (data && Array.isArray(data.requests)) return data.requests;
    } catch (_) {}
    try {
      return JSON.parse(localStorage.getItem('jabegu_profile_requests') || '[]');
    } catch (_) {
      return [];
    }
  },

  reviewProfileUpdate: async function (requestId, tenantUsername, isApproved, updatedData) {
    try {
      await apiFetch('/admin/review-profile-update', {
        method: 'POST',
        body: JSON.stringify({ requestId, tenantUsername, isApproved })
      });
    } catch (_) {}

    try {
      let reqs = JSON.parse(localStorage.getItem('jabegu_profile_requests') || '[]');
      reqs = reqs.filter(r => r.id !== requestId);
      localStorage.setItem('jabegu_profile_requests', JSON.stringify(reqs));

      if (isApproved && updatedData) {
        const currentU = JSON.parse(localStorage.getItem('user_session') || '{}');
        if (currentU.username === tenantUsername) {
          if (updatedData.fullName) currentU.name = updatedData.fullName;
          if (updatedData.phone) currentU.phone = updatedData.phone;
          localStorage.setItem('user_session', JSON.stringify(currentU));
          localStorage.setItem('name', currentU.name);
        }
      }
    } catch (_) {}
    return { success: true };
  },

  // K. Notices System (Admin & Rentee)
  getAdminNotices: async function () {
    return this.getNotices();
  },

  getNotices: async function () {
    try {
      const data = await apiFetch('/admin/notices');
      if (Array.isArray(data)) return data;
      if (data && Array.isArray(data.notices)) return data.notices;
    } catch (_) {}
    try {
      return JSON.parse(localStorage.getItem('jabegu_admin_notices') || '[]');
    } catch (_) {
      return [];
    }
  },

  getRenteeNotices: async function () {
    try {
      const data = await apiFetch('/rentee/notices');
      if (Array.isArray(data)) return data;
      if (data && Array.isArray(data.notices)) return data.notices;
    } catch (_) {}
    return [];
  },

  postNotice: async function (noticeData) {
    try {
      return await apiFetch('/admin/post-notice', {
        method: 'POST',
        body: JSON.stringify(noticeData)
      });
    } catch (err) {
      if (err && err.status === 404) {
        return await apiFetch('/admin/notices', {
          method: 'POST',
          body: JSON.stringify(noticeData)
        });
      }
      throw err;
    }
  },

  deleteNotice: async function (noticeId) {
    try {
      return await apiFetch('/admin/delete-notice', {
        method: 'POST',
        body: JSON.stringify({ noticeId })
      });
    } catch (err) {
      if (err && err.status === 404) {
        return await apiFetch(`/admin/notice/${encodeURIComponent(noticeId)}`, {
          method: 'DELETE'
        });
      }
      throw err;
    }
  },

  // L. Maintenance System (Admin & Rentee)
  createMaintenanceRequest: async function (payload) {
    const authUser = AuthMemory.getUsername();
    if (!authUser) throw new Error('अनधिकृत अनुरोध (Unauthorized)');

    const safePayload = {
      ...payload,
      tenantUsername: authUser // Enforce authenticated session username
    };

    return apiFetch('/rentee/create-maintenance', {
      method: 'POST',
      body: JSON.stringify(safePayload)
    });
  },

  getMaintenanceRequests: async function () {
    const data = await apiFetch('/admin/maintenance-requests');
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.requests)) return data.requests;
    return [];
  },

  getMyMaintenance: async function () {
    const authUser = AuthMemory.getUsername();
    if (!authUser) return [];
    const data = await apiFetch(`/rentee/my-maintenance/${encodeURIComponent(authUser)}`);
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.requests)) return data.requests;
    return [];
  },

  updateMaintenanceStatus: async function (requestId, status) {
    return apiFetch('/admin/update-maintenance-status', {
      method: 'POST',
      body: JSON.stringify({ requestId, status })
    });
  },

  // 3. Rentee Operations
  // Rentee Password Change (Derives tenantUsername from authenticated session)
  renteeChangePassword: async function (currentPassword, newPassword) {
    const authUser = AuthMemory.getUsername();
    if (!authUser) throw new Error('अनधिकृत अनुरोध (Unauthorized)');

    let cur = currentPassword;
    let nxt = newPassword;
    if (arguments.length === 3) {
      cur = arguments[1];
      nxt = arguments[2];
    }

    return apiFetch('/rentee/change-password', {
      method: 'POST',
      body: JSON.stringify({ tenantUsername: authUser, currentPassword: cur, newPassword: nxt })
    });
  },

  // Profile Edit Request (Derives tenantUsername from authenticated session)
  requestProfileUpdate: async function (fullName, phone) {
    const authUser = AuthMemory.getUsername();
    if (!authUser) throw new Error('अनधिकृत अनुरोध (Unauthorized)');

    let name = fullName;
    let ph = phone;
    if (arguments.length === 3) {
      name = arguments[1];
      ph = arguments[2];
    }

    return apiFetch('/rentee/request-profile-update', {
      method: 'POST',
      body: JSON.stringify({ tenantUsername: authUser, fullName: name, phone: ph })
    });
  },

  // Fetch Tenant Bills (Derived from session for rentees)
  getMyBills: async function (tenantUsername) {
    const authUser = AuthMemory.getUsername();
    const authRole = AuthMemory.getRole();
    const resolvedUsername = (authRole === 'owner' && tenantUsername) ? tenantUsername : authUser;

    if (!resolvedUsername) {
      throw new Error('सेसन फेला परेन। कृपया लगइन गर्नुहोस्।');
    }

    const data = await apiFetch(`/rentee/my-bills/${encodeURIComponent(resolvedUsername)}`);
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.bills)) return data.bills;
    return [];
  },

  // Submit Payment Proof Image
  submitProof: async function (billId, base64Image) {
    return apiFetch('/rentee/submit-proof', {
      method: 'POST',
      body: JSON.stringify({ billId, base64Image })
    });
  },

  // Serve / Display Proof Image
  getProofImageUrl: function (proof) {
    if (!proof) return './img/logo.png';
    if (proof.startsWith('data:') || proof.startsWith('http://') || proof.startsWith('https://')) {
      return proof;
    }
    const cleanName = proof.replace(/^data\/uploads\/payments\//, '').replace(/^.*\//, '');
    const token = AuthMemory.getToken();
    const tokenParam = token ? `?token=${encodeURIComponent(token)}` : '';
    return `${API_BASE}/rentee/payment-proof/${cleanName}${tokenParam}`;
  },

  loadProofImageBlob: async function (proof) {
    if (!proof) return './img/logo.png';
    if (proof.startsWith('data:')) return proof;
    const cleanName = proof.replace(/^data\/uploads\/payments\//, '').replace(/^.*\//, '');
    const token = AuthMemory.getToken();
    try {
      const url = `${API_BASE}/rentee/payment-proof/${cleanName}`;
      const res = await fetch(url, {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const blob = await res.blob();
        return URL.createObjectURL(blob);
      }
    } catch (_) {}
    return this.getProofImageUrl(proof);
  }
};

// ==========================================
// १. लगइन प्रणाली (Login Panel Logic with Hardened Rate-Limit UX)
// ==========================================
const LoginSystem = {
  failedAttempts: 0,
  lockoutTimer: null,
  lockoutEndTime: 0,

  init: function () {
    const self = this;

    setTimeout(function () {
      $('#body_loading').addClass('hide');
    }, 400);

    // Surface session expiration or unauthorized redirect notice clearly
    try {
      const params = new URLSearchParams(window.location.search);
      const reason = params.get('reason');
      if (reason === 'session_expired') {
        $('#login_msg').css({ color: '#f59e0b', display: 'block' }).text(
          'तपाईंको सेसन समाप्त भएको छ। कृपया पुनः लगइन गर्नुहोस्। (Session expired. Please log in again.)'
        );
      } else if (reason === 'unauthorized') {
        $('#login_msg').css({ color: '#ef4444', display: 'block' }).text(
          'तपाईंलाई यो कार्य गर्ने अनुमति छैन। (Not authorized for this action.)'
        );
      }
    } catch (_) {}

    // Auto-fill username from localStorage if available
    const savedUser = localStorage.getItem('username');
    if (savedUser && $('#account_input').length) {
      $('#account_input').val(savedUser);
    }

    $('#account_input').on('keypress', function (e) {
      if (e.which === 13) {
        e.preventDefault();
        $('#account_password').focus();
      }
    });

    $('#login_form').on('submit', function (e) {
      e.preventDefault();
      self.authenticateUser();
    });
  },

  startLockout: function (seconds, customMsg) {
    const self = this;
    if (this.lockoutTimer) clearInterval(this.lockoutTimer);
    this.lockoutEndTime = Date.now() + seconds * 1000;

    const updateUI = () => {
      const remainingSecs = Math.max(0, Math.ceil((self.lockoutEndTime - Date.now()) / 1000));
      if (remainingSecs <= 0) {
        clearInterval(self.lockoutTimer);
        self.lockoutTimer = null;
        $('#login_btn').prop('disabled', false).find('.btn-text').text('लगइन गर्नुहोस्');
        $('#login_msg').css('color', '#94a3b8').text('');
        return;
      }
      $('#login_btn').prop('disabled', true).find('.btn-text').text(`प्रतिक्षा गर्नुहोस् (${remainingSecs}s)`);
      const msg = customMsg || `धेरै पटक गलत प्रयास भयो। कृपया ${remainingSecs} सेकेन्ड पर्खनुहोस्... (Too many failed attempts. Please wait ${remainingSecs}s...)`;
      $('#login_msg').css({ color: '#ef4444', display: 'block' }).text(msg);
    };

    updateUI();
    this.lockoutTimer = setInterval(updateUI, 1000);
  },

  authenticateUser: async function () {
    if (this.lockoutTimer && Date.now() < this.lockoutEndTime) {
      return;
    }

    $('#login_msg').text('');
    const username = $('#account_input').val().trim().toLowerCase();
    const passwordPlain = ($('#account_password').val() || '').trim();

    if (!username || !passwordPlain) {
      $('#login_msg').css('color', '#ef4444').text('कृपया प्रयोगकर्ता नाम र पासवर्ड प्रविष्ट गर्नुहोस्।');
      return;
    }

    $('#login_btn').prop('disabled', true).find('.btn-text').text('प्रमाणिकरण हुँदैछ...');

    try {
      const response = await ApiService.login(username, passwordPlain);
      if (response && (response.success || response.role || response.token)) {
        // Reset lockout and failed attempts
        this.failedAttempts = 0;
        if (this.lockoutTimer) {
          clearInterval(this.lockoutTimer);
          this.lockoutTimer = null;
        }

        const authPayload = {
          username: response.username || username,
          name: response.name || (username === 'admin' ? 'Devendra Kumar Jabegu' : username),
          role: response.role || (username === 'admin' ? 'owner' : 'rentee'),
          token: response.token
        };

        // In-memory token storage
        AuthMemory.setToken(response.token);
        AuthMemory.setSession(authPayload);

        // One-time transient handoff to rent-portal.html via sessionStorage (immediately purged upon load)
        try {
          if (response.token) {
            sessionStorage.setItem('__jabegu_jwt_handoff__', response.token);
          }
        } catch (_) {}

        // Non-sensitive display attributes saved in localStorage
        localStorage.setItem('username', authPayload.username);
        localStorage.setItem('name', authPayload.name);
        localStorage.setItem('role', authPayload.role);

        // Create unique season/session slug
        const sessionSlug = SessionManager.createSession(authPayload);
        window.location.href = `rent-portal.html?sess=${encodeURIComponent(sessionSlug)}`;
        return;
      } else {
        throw new Error(response.message || response.error || 'प्रमाणिकरण असफल भयो (Authentication failed)');
      }
    } catch (err) {
      this.failedAttempts++;

      if (err.status === 429 || err.code === 'TOO_MANY_REQUESTS') {
        const retrySecs = (err.retryAfterMinutes ? err.retryAfterMinutes * 60 : 60);
        this.startLockout(retrySecs, err.message);
      } else if (err.isDisabledAccount || err.status === 403) {
        $('#disabled_modal_text').text('तपाईंको खाता घरधनीद्वारा निष्क्रीय गरिएको छ। कृपया प्रशासनसँग सम्पर्क गर्नुहोस्।');
        $('#disabled_account_modal').removeClass('hide');
        $('#login_btn').prop('disabled', false).find('.btn-text').text('लगइन गर्नुहोस्');
      } else {
        if (this.failedAttempts >= 3) {
          // Lock submit button briefly (30s) after 3 failed attempts to avoid rate limiting
          this.startLockout(30);
        } else {
          $('#login_msg').css('color', '#ef4444').text(err.message || 'प्रयोगकर्ता नाम वा पासवर्ड मिलेन (Authentication failed)');
          $('#login_btn').prop('disabled', false).find('.btn-text').text('लगइन गर्नुहोस्');
        }
      }
    }
  }
};

// ==========================================
// २. मुख्य ड्यासबोर्ड प्रणाली (Portal Dashboard Logic)
// ==========================================

// Global Exposure for HTML Event Handlers
window.LoginSystem = LoginSystem;
window.ApiService = ApiService;
window.SessionManager = SessionManager;
window.AuthMemory = AuthMemory;

$(document).ready(function () {
  if ($("#login_form").length > 0) {
    LoginSystem.init();
  }
});
