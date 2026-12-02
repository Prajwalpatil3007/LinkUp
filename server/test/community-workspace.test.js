import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'community-workspace-test-secret-32-characters-long';
process.env.FRONTEND_URL = 'http://localhost:5173';
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.AI_GATEWAY_API_KEY;
delete process.env.AI_MODEL;

const { default: app } = await import('../app.js');
const { localStore } = await import('../config/db.js');
const { CommunityContent } = await import('../models/CommunityContent.js');
const { CommunityMember } = await import('../models/CommunityMember.js');
const { Notification } = await import('../models/Notification.js');
const { attachWorkspaceRealtime } = await import('../workspace/events.js');
const requireClient = createRequire(new URL('../../client/package.json', import.meta.url));
const { io } = requireClient('socket.io-client');

test('community workspace enforces membership and persists collaboration features', async () => {
  for (const key of ['users', 'profiles', 'communities', 'communityMembers', 'communityPosts', 'communityContent', 'notifications', 'projects']) localStore.data[key] = [];
  const server = createServer(app);
  const realtime = attachWorkspaceRealtime(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const sockets = [];
  const request = async (method, path, body, token, expected = 200) => {
    const response = await fetch(`${origin}/api${path}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
    return data;
  };
  try {
    const owner = await request('POST', '/auth/register', { name: 'Community Owner', email: 'community-owner@test.invalid', password: 'Testing123!' }, null, 201);
    const member = await request('POST', '/auth/register', { name: 'Community Member', email: 'community-member@test.invalid', password: 'Testing123!' }, null, 201);
    const outsider = await request('POST', '/auth/register', { name: 'Community Outsider', email: 'community-outsider@test.invalid', password: 'Testing123!' }, null, 201);
    const category = 'Academics and Research';
    const { community } = await request('POST', '/communities', { name: 'Workspace QA', description: 'A private community for testing collaboration.', category, isPrivate: true }, owner.token, 201);
    const workspace = `/communities/${community._id}/workspace`;
    const ownerMemberIndex = localStore.data.communityMembers.findIndex(entry => String(entry.community) === String(community._id) && String(entry.user) === String(owner.user._id));
    assert.notEqual(ownerMemberIndex, -1);
    const ownerMember = localStore.data.communityMembers.splice(ownerMemberIndex, 1)[0];
    const ownerCommunity = await request('GET', `/communities/${community._id}`, undefined, owner.token);
    assert.equal(ownerCommunity.isMember, true);
    await request('GET', `${workspace}/overview`, undefined, owner.token);
    localStore.data.communityMembers.push(ownerMember);
    await request('GET', `/communities/${community._id}`, undefined, outsider.token, 404);
    await request('POST', `/communities/${community._id}/join`, {}, member.token);
    await request('GET', `${workspace}/overview`, undefined, member.token, 403);
    const pending = await request('GET', `${workspace}/members`, undefined, owner.token);
    const requestEntry = pending.members.find(entry => String(entry.user?._id || entry.user) === String(member.user._id));
    assert.equal(requestEntry.status, 'pending');
    await request('PUT', `${workspace}/members/${requestEntry._id}/request`, { action: 'accept' }, owner.token);
    await request('GET', `${workspace}/overview`, undefined, member.token);

    const memberSocket = io(origin, { path: '/api/workspace-socket', auth: { token: member.token }, transports: ['websocket'] });
    sockets.push(memberSocket);
    await once(memberSocket, 'connect');
    const joined = await new Promise(resolve => memberSocket.emit('community:join', community._id, resolve));
    assert.equal(joined.success, true);
    const sent = await new Promise(resolve => memberSocket.emit('community:send', { communityId: community._id, text: 'Live group message', channel: 'general' }, resolve));
    assert.equal(sent.success, true);
    assert.equal(sent.item.content, 'Live group message');
    const outsiderSocket = io(origin, { path: '/api/workspace-socket', auth: { token: outsider.token }, transports: ['websocket'] });
    sockets.push(outsiderSocket);
    await once(outsiderSocket, 'connect');
    const denied = await new Promise(resolve => outsiderSocket.emit('community:join', community._id, resolve));
    assert.equal(denied.success, false);

    await request('POST', `${workspace}/items`, { type: 'announcement', title: 'Moderator update', content: 'A pinned notice.' }, owner.token, 201);
    await request('POST', `${workspace}/items`, { type: 'announcement', title: 'Unauthorized notice', content: 'Should fail.' }, member.token, 403);
    const { item: discussion } = await request('POST', `${workspace}/items`, { type: 'discussion', title: 'Research question', content: 'Which method should we use?' }, member.token, 201);
    await request('POST', `${workspace}/items/${discussion._id}/comments`, { content: 'Consider a pilot study.' }, owner.token, 201);
    await request('POST', `${workspace}/items/${discussion._id}/reactions`, { emoji: '👏' }, owner.token);
    await request('POST', `${workspace}/items/${discussion._id}/bookmark`, {}, owner.token);

    const { item: event } = await request('POST', `${workspace}/items`, { type: 'event', title: 'Research workshop', content: 'Methods session', data: { startsAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(), rsvps: [] } }, owner.token, 201);
    await request('POST', `${workspace}/items/${event._id}/rsvp`, { status: 'going' }, member.token);
    await request('POST', `${workspace}/items/${event._id}/rsvp`, { status: 'attended' }, member.token, 403);

    const { item: poll } = await request('POST', `${workspace}/items`, { type: 'poll', title: 'Choose a topic', content: 'Vote', data: { options: [{ label: 'Health', votes: [] }, { label: 'Education', votes: [] }] } }, owner.token, 201);
    await request('POST', `${workspace}/items/${poll._id}/vote`, { optionIndex: 1 }, member.token);
    const listed = await request('GET', `${workspace}/items?type=poll`, undefined, member.token);
    assert.equal(listed.items[0].data.options[1].votes.length, 1);

    const { item: proposal } = await request('POST', `${workspace}/items`, { type: 'project', title: 'Community data atlas', content: 'Build a shared map.' }, member.token, 201);
    const linked = await request('POST', `${workspace}/items/${proposal._id}/link-project`, {}, member.token, 201);
    assert.ok(linked.projectId);

    const folder = await request('POST', `${workspace}/items`, { type: 'resource', title: 'Workshop materials', data: { isFolder: true, folder: '' } }, owner.token, 201);
    assert.equal(folder.item.data.isFolder, true);
    const form = new FormData();
    form.append('file', new Blob(['Community handout'], { type: 'text/plain' }), 'handout.txt');
    const uploadResponse = await fetch(`${origin}/api${workspace}/resources/upload`, { method: 'POST', headers: { Authorization: `Bearer ${owner.token}` }, body: form });
    assert.equal(uploadResponse.status, 201);
    const uploaded = await uploadResponse.json();
    assert.ok(uploaded.item.data.storageKey.startsWith(`${community._id}/`));
    await request('POST', `${workspace}/items`, { type: 'resource', title: 'Forged file', data: { storageKey: 'a'.repeat(24) + '/' + 'b'.repeat(36) } }, owner.token, 400);
    const fileResponse = await fetch(`${origin}/api${workspace}/resources/${uploaded.item._id}/download`, { headers: { Authorization: `Bearer ${member.token}` } });
    assert.equal(fileResponse.status, 200);
    assert.equal(await fileResponse.text(), 'Community handout');
    await request('DELETE', `${workspace}/items/${uploaded.item._id}`, undefined, owner.token);

    const stats = await request('GET', `${workspace}/analytics`, undefined, owner.token);
    assert.equal(stats.analytics.totalMembers, 2);
    await request('GET', `${workspace}/analytics`, undefined, member.token, 403);
    await request('POST', `${workspace}/assistant`, { prompt: 'Where is the workshop?' }, member.token, 503);
    await request('POST', `${workspace}/invitations`, { email: 'community-outsider@test.invalid' }, owner.token, 201);
    await request('POST', `/communities/${community._id}/join`, {}, outsider.token);
    assert.equal((await CommunityMember.find({ community: community._id })).length, 3);

    await CommunityContent.findByIdAndUpdate(event._id, { data: { ...event.data, rsvps: [{ user: member.user._id, status: 'going' }] } });
    const before = await Notification.countDocuments({ recipient: member.user._id, type: 'community' });
    const { sendWorkspaceReminders } = await import('../workspace/reminders.js');
    await sendWorkspaceReminders(Date.now());
    const after = await Notification.countDocuments({ recipient: member.user._id, type: 'community' });
    assert.ok(after > before);
  } finally {
    for (const socket of sockets) socket.disconnect();
    await new Promise(resolve => realtime.close(resolve));
    await new Promise(resolve => server.close(resolve));
  }
});
