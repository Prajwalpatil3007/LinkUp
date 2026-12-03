import express from 'express';
import { 
  getCommunities, 
  getCommunityById, 
  createCommunity, 
  joinCommunity, 
  leaveCommunity, 
  getCommunityPosts, 
  createCommunityPost, 
  likePost, 
  addComment 
} from '../controllers/communityController.js';
import { protect } from '../middleware/auth.js';
import { validateCategory, sanitizeContent } from '../middleware/validate.js';
import communityWorkspaceRoutes from './communityWorkspaceRoutes.js';

const router = express.Router();
router.use(protect);

router.get('/', getCommunities);
router.use('/:id/workspace', communityWorkspaceRoutes);
router.get('/:id', getCommunityById);
router.post('/', sanitizeContent, validateCategory, createCommunity);
router.post('/:id/join', joinCommunity);
router.post('/:id/leave', leaveCommunity);
router.get('/:id/posts', getCommunityPosts);
router.post('/:id/posts', sanitizeContent, createCommunityPost);
router.post('/posts/:postId/like', likePost);
router.post('/posts/:postId/comments', sanitizeContent, addComment);

export default router;
