import mongoose from 'mongoose';
import { createModel } from './modelFactory.js';

const communityContentSchema = {
  community: { type: mongoose.Schema.Types.ObjectId, ref: 'Community', required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['announcement', 'discussion', 'event', 'project', 'poll', 'idea', 'course', 'learningPath', 'resource', 'mentorship', 'challenge', 'report', 'chat'], required: true },
  title: { type: String, required: true, maxlength: 240 },
  content: { type: String, default: '', maxlength: 20000 },
  category: { type: String, default: 'general' },
  channel: { type: String, default: 'general' },
  data: { type: mongoose.Schema.Types.Mixed, default: {} },
  reactions: [{ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, emoji: String }],
  comments: [{ author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, content: String, createdAt: { type: Date, default: Date.now } }],
  bookmarks: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  pinned: { type: Boolean, default: false },
  acceptedAnswer: { type: String, default: '' },
  hidden: { type: Boolean, default: false }
};

export const CommunityContent = createModel('CommunityContent', communityContentSchema, 'communityContent');
