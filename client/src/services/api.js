import axios from 'axios';
import { apiBaseUrl } from './apiBaseUrl';
import { firebaseAuth } from './firebase';

const api = axios.create({
  baseURL: apiBaseUrl(import.meta.env.VITE_API_URL),
  headers: {
    'Content-Type': 'application/json'
  }
});

// Firebase ID tokens are refreshed before every API request.
api.interceptors.request.use(
  async (config) => {
    const authUser = firebaseAuth?.currentUser;
    if (authUser) {
      const token = await authUser.getIdToken();
      config.headers.Authorization = `Bearer ${token}`;
    } else {
      delete config.headers.Authorization;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Intercept responses for global error handling
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const responseError = new Error(error.response?.data?.message || error.message || 'Something went wrong');
    responseError.status = error.response?.status;
    responseError.code = error.response?.data?.code || error.code;
    return Promise.reject(responseError);
  }
);

export const authAPI = {
  activate: (data) => api.post('/auth/activate', data),
  migrateLegacyLogin: (data) => api.post('/auth/migrate-login', data),
  login: () => api.post('/auth/login'),
  logout: () => api.post('/auth/logout'),
  getMe: () => api.get('/auth/me')
};

export const userAPI = {
  getUsers: (params) => api.get('/users', { params }),
  getUserById: (id) => api.get(`/users/${id}`),
  updateMe: (data) => api.put('/users/me', data),
  getProfile: (userId) => api.get(`/users/profile/${userId}`),
  updateMyProfile: (data) => api.put('/users/profile/me', data)
};

export const opportunityAPI = {
  getAll: (params) => api.get('/opportunities', { params }),
  getById: (id) => api.get(`/opportunities/${id}`),
  create: (data) => api.post('/opportunities', data),
  update: (id, data) => api.put(`/opportunities/${id}`, data),
  delete: (id) => api.delete(`/opportunities/${id}`),
  apply: (id, data) => api.post(`/opportunities/${id}/apply`, data),
  getApplications: (id) => api.get(`/opportunities/${id}/applications`)
};

export const assistanceAPI = {
  getAll: (params) => api.get('/assistance-requests', { params }),
  getById: (id) => api.get(`/assistance-requests/${id}`),
  create: (data) => api.post('/assistance-requests', data)
};

export const applicationAPI = {
  getMyApplications: () => api.get('/applications/me'),
  updateStatus: (id, data) => api.put(`/applications/${id}/status`, data),
  withdraw: (id) => api.put(`/applications/${id}/withdraw`)
};

export const projectAPI = {
  getAll: (params) => api.get('/projects', { params }),
  getById: (id) => api.get(`/projects/${id}`),
  create: (data) => api.post('/projects', data),
  requestJoin: (id, data) => api.post(`/projects/${id}/join`, data),
  handleJoinRequest: (id, requestId, action) => api.put(`/projects/${id}/requests/${requestId}`, { action })
};

export const communityAPI = {
  getAll: (params) => api.get('/communities', { params }),
  getById: (id) => api.get(`/communities/${id}`),
  create: (data) => api.post('/communities', data),
  join: (id) => api.post(`/communities/${id}/join`),
  leave: (id) => api.post(`/communities/${id}/leave`),
  getPosts: (id) => api.get(`/communities/${id}/posts`),
  createPost: (id, data) => api.post(`/communities/${id}/posts`, data),
  likePost: (postId) => api.post(`/communities/posts/${postId}/like`),
  addComment: (postId, data) => api.post(`/communities/posts/${postId}/comments`, data),
  workspace: (id) => `/communities/${id}/workspace`,
  overview: (id) => api.get(`/communities/${id}/workspace/overview`),
  getItems: (id, params) => api.get(`/communities/${id}/workspace/items`, { params }),
  createItem: (id, data) => api.post(`/communities/${id}/workspace/items`, data),
  updateItem: (id, itemId, data) => api.put(`/communities/${id}/workspace/items/${itemId}`, data),
  deleteItem: (id, itemId) => api.delete(`/communities/${id}/workspace/items/${itemId}`),
  deleteItem: (id, itemId) => api.delete(`/communities/${id}/workspace/items/${itemId}`),
  react: (id, itemId, emoji = '👍') => api.post(`/communities/${id}/workspace/items/${itemId}/reactions`, { emoji }),
  comment: (id, itemId, data) => api.post(`/communities/${id}/workspace/items/${itemId}/comments`, data),
  bookmark: (id, itemId) => api.post(`/communities/${id}/workspace/items/${itemId}/bookmark`),
  rsvp: (id, itemId, status = 'going', userId) => api.post(`/communities/${id}/workspace/items/${itemId}/rsvp`, { status, ...(userId ? { userId } : {}) }),
  eventFeedback: (id, itemId, data) => api.post(`/communities/${id}/workspace/items/${itemId}/feedback`, data),
  votePoll: (id, itemId, optionIndex) => api.post(`/communities/${id}/workspace/items/${itemId}/vote`, { optionIndex }),
  updateProgress: (id, itemId) => api.post(`/communities/${id}/workspace/items/${itemId}/progress`),
  members: (id, params) => api.get(`/communities/${id}/workspace/members`, { params }),
  setMemberRole: (id, memberId, role) => api.put(`/communities/${id}/workspace/members/${memberId}/role`, { role }),
  reviewRequest: (id, memberId, action) => api.put(`/communities/${id}/workspace/members/${memberId}/request`, { action }),
  invite: (id, email) => api.post(`/communities/${id}/workspace/invitations`, { email }),
  updateSettings: (id, data) => api.put(`/communities/${id}/workspace/settings`, data),
  leaderboard: (id) => api.get(`/communities/${id}/workspace/leaderboard`),
  analytics: (id) => api.get(`/communities/${id}/workspace/analytics`),
  uploadResource: (id, formData, onUploadProgress) => api.post(`/communities/${id}/workspace/resources/upload`, formData, { headers: { 'Content-Type': 'multipart/form-data' }, onUploadProgress }),
  downloadResource: (id, itemId, inline = false) => api.get(`/communities/${id}/workspace/resources/${itemId}/download${inline ? '?inline=true' : ''}`, { responseType: 'blob' }),
  askAssistant: (id, prompt) => api.post(`/communities/${id}/workspace/assistant`, { prompt }),
  linkProject: (id, itemId) => api.post(`/communities/${id}/workspace/items/${itemId}/link-project`)
};

export const organizationAPI = {
  getAll: (params) => api.get('/organizations', { params }),
  getById: (id) => api.get(`/organizations/${id}`),
  create: (data) => api.post('/organizations', data),
  submitVerification: (id, data) => api.post(`/organizations/${id}/verification`, data)
};

export const messageAPI = {
  getConversations: () => api.get('/messages/conversations'),
  getMessages: (partnerId) => api.get(`/messages/${partnerId}`),
  sendMessage: (data) => api.post('/messages', data)
};

export const notificationAPI = {
  getAll: () => api.get('/notifications'),
  markRead: (id) => api.put(`/notifications/${id}/read`),
  markAllRead: () => api.put('/notifications/mark-all-read')
};

export const resourceAPI = {
  getAll: (params) => api.get('/resources', { params }),
  create: (data) => api.post('/resources', data),
  upvote: (id) => api.post(`/resources/${id}/upvote`)
};

export const adminAPI = {
  getStats: () => api.get('/admin/stats'),
  getUsers: () => api.get('/admin/users'),
  toggleSuspend: (id) => api.put(`/admin/users/${id}/suspend`),
  verifyOrganization: (id, data) => api.put(`/admin/organizations/${id}/verify`, data),
  getReports: () => api.get('/admin/reports'),
  submitReport: (data) => api.post('/admin/reports', data),
  resolveReport: (id, data) => api.put(`/admin/reports/${id}/resolve`, data)
};

export default api;
