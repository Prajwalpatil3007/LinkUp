import express from 'express';
import { protect } from '../middleware/auth.js';
import { sanitizeContent } from '../middleware/validate.js';
import { wrap } from '../workspace/routes.js';
import {
  communityUpload, loadCommunityWorkspace, getWorkspaceOverview, listWorkspaceItems,
  createWorkspaceItem, updateWorkspaceItem, deleteWorkspaceItem, reactToWorkspaceItem,
  commentOnWorkspaceItem, bookmarkWorkspaceItem, rsvpEvent, submitEventFeedback, voteInPoll, updateLearningProgress, searchMembers,
  updateMemberRole, reviewMembershipRequest, inviteCommunityMember, updateCommunitySettings, getLeaderboard, uploadCommunityResource,
  downloadCommunityResource, askCommunityAssistant, getCommunityAnalytics,
  linkCommunityProject
} from '../controllers/communityWorkspaceController.js';

const router = express.Router({ mergeParams: true });
router.use(protect, wrap(loadCommunityWorkspace));
router.get('/overview', wrap(getWorkspaceOverview));
router.get('/items', wrap(listWorkspaceItems));
router.post('/items', sanitizeContent, wrap(createWorkspaceItem));
router.put('/items/:itemId', sanitizeContent, wrap(updateWorkspaceItem));
router.delete('/items/:itemId', wrap(deleteWorkspaceItem));
router.post('/items/:itemId/reactions', wrap(reactToWorkspaceItem));
router.post('/items/:itemId/comments', sanitizeContent, wrap(commentOnWorkspaceItem));
router.post('/items/:itemId/bookmark', wrap(bookmarkWorkspaceItem));
router.post('/items/:itemId/rsvp', wrap(rsvpEvent));
router.post('/items/:itemId/feedback', sanitizeContent, wrap(submitEventFeedback));
router.post('/items/:itemId/vote', wrap(voteInPoll));
router.post('/items/:itemId/progress', wrap(updateLearningProgress));
router.post('/items/:itemId/link-project', wrap(linkCommunityProject));
router.get('/members', wrap(searchMembers));
router.put('/members/:memberId/role', wrap(updateMemberRole));
router.put('/members/:memberId/request', wrap(reviewMembershipRequest));
router.post('/invitations', wrap(inviteCommunityMember));
router.put('/settings', wrap(updateCommunitySettings));
router.get('/leaderboard', wrap(getLeaderboard));
router.get('/analytics', wrap(getCommunityAnalytics));
router.post('/resources/upload', communityUpload.single('file'), wrap(uploadCommunityResource));
router.get('/resources/:itemId/download', wrap(downloadCommunityResource));
router.post('/assistant', wrap(askCommunityAssistant));

export default router;
