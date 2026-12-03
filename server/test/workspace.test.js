import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'workspace-integration-test-secret-32-characters';
process.env.FRONTEND_URL = 'http://localhost:5173';
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.SUPABASE_STORAGE_BUCKET;
delete process.env.AI_GATEWAY_API_KEY;
delete process.env.GITHUB_CLIENT_ID;
const { default: app } = await import('../app.js');
const { connectDB, localStore } = await import('../config/db.js');
const { default: mongoose } = await import('mongoose');
const { attachWorkspaceRealtime } = await import('../workspace/events.js');
const { sendWorkspaceReminders } = await import('../workspace/reminders.js');
const { Project } = await import('../models/Project.js');
const { Task, Invitation } = await import('../workspace/models.js');
const requireClient = createRequire(new URL('../../client/package.json', import.meta.url));
const { io } = requireClient('socket.io-client');
const category = 'Academics and Research';
function minimalPdf(label) {
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Resources << >> /Contents 4 0 R >>\nendobj\n',
    '4 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj\n',
  ];
  let pdf = `%PDF-1.4\n%${label}\n`;
  const offsets = objects.map((object) => {
    const offset = Buffer.byteLength(pdf);
    pdf += object;
    return offset;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}
for (const storage of ['local', 'mongodb']) {
  await test(
    `${storage}: full project workspace and access boundaries`,
    { timeout: 180000 },
    async (t) => {
      let mongo, server, realtime;
      const clients = [];
      try {
        if (storage === 'mongodb') {
          const { MongoMemoryServer } = await import('mongodb-memory-server');
          mongo = await MongoMemoryServer.create();
          process.env.MONGODB_URI = mongo.getUri('workspace-tests');
          await connectDB();
          assert.equal(mongoose.connection.readyState, 1);
        } else {
          for (const key of Object.keys(localStore.data)) localStore.data[key] = [];
        }
        server = createServer(app);
        realtime = attachWorkspaceRealtime(server);
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const origin = `http://127.0.0.1:${server.address().port}`;
        const request = async (method, path, body, token, status = 200) => {
          const response = await fetch(origin + '/api' + path, {
            method,
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          });
          const data = await response.json();
          assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(data)}`);
          assert.doesNotMatch(
            JSON.stringify(data),
            /"(?:password|resetPasswordToken|encryptedToken|tokenHash|_doc)":/,
          );
          return data;
        };
        let lead,
          member,
          viewer,
          outsider,
          project,
          other,
          task,
          pdfV2,
          dependency,
          milestone,
          meeting,
          file,
          discussion,
          message,
          invite;
        const ws = (path) => `/projects/${project._id}/workspace${path}`;
        const load = (token) => request('GET', ws(''), undefined, token);
        await t.test(
          'existing registration, login, project creation and public sections still work',
          async () => {
            const register = async (name) =>
              request(
                'POST',
                '/auth/register',
                { name, email: `${name.toLowerCase()}@gmail.com`, password: 'Testing123!' },
                null,
                201,
              );
            lead = await register('Owner');
            member = await register('Member');
            viewer = await register('Viewer');
            outsider = await register('Outsider');
            await request('POST', '/auth/login', {
              email: 'owner@gma.com',
              password: 'Testing123!',
            }, null, 400);
            await request('POST', '/auth/login', {
              email: 'unknown.user@gmail.com',
              password: 'Testing123!',
            }, null, 401);
            await request('POST', '/auth/login', {
              email: 'owner@gmail.com',
              password: 'WrongPassword123!',
            }, null, 401);
            const login = await request('POST', '/auth/login', {
              email: 'owner@gmail.com',
              password: 'Testing123!',
            });
            assert.equal(login.user.name, 'Owner');
            ({ project } = await request(
              'POST',
              '/projects',
              {
                title: 'Workspace Test Project',
                description: 'A shared student project',
                category,
              },
              lead.token,
              201,
            ));
            ({ project: other } = await request(
              'POST',
              '/projects',
              { title: 'Other Project', description: 'Other project', category },
              outsider.token,
              201,
            ));
            await request('GET', `/projects/${project._id}`);
            for (const path of ['/opportunities', '/communities', '/organizations', '/resources'])
              await request('GET', path);
            const data = await load(lead.token);
            assert.equal(data.role, 'Project Owner');
            assert.equal(data.tasks.length, 0);
            assert.equal(data.analytics.completion, 0);
          },
        );
        await t.test(
          'workspace membership is mandatory; invitations are scoped, single use and revocable',
          async () => {
            await request('GET', ws(''), undefined, null, 401);
            await request('GET', ws(''), undefined, outsider.token, 404);
            invite = await request(
              'POST',
              ws('/invitations'),
              { email: 'member@example.test', role: 'Team Member' },
              lead.token,
              201,
            );
            await request(
              'POST',
              `/projects/invitations/${invite.token}/accept`,
              {},
              outsider.token,
              403,
            );
            await request('POST', `/projects/invitations/${invite.token}/accept`, {}, member.token);
            await request(
              'POST',
              `/projects/invitations/${invite.token}/accept`,
              {},
              member.token,
              400,
            );
            const viewInvite = await request(
              'POST',
              ws('/invitations'),
              { role: 'Viewer' },
              lead.token,
              201,
            );
            await request(
              'POST',
              `/projects/invitations/${viewInvite.token}/accept`,
              {},
              viewer.token,
            );
            const revoked = await request('POST', ws('/invitations'), {}, lead.token, 201);
            await request('DELETE', ws(`/invitations/${revoked.invitation._id}`), {}, lead.token);
            await request(
              'POST',
              `/projects/invitations/${revoked.token}/accept`,
              {},
              outsider.token,
              400,
            );
            assert.equal((await load(member.token)).role, 'Team Member');
            assert.equal((await load(viewer.token)).role, 'Viewer');
          },
        );
        await t.test(
          'owner, leader, member and viewer permissions are enforced by the API',
          async () => {
            for (const token of [member.token, viewer.token])
              await request('PATCH', ws('/settings'), { title: 'Unauthorized' }, token, 403);
            await request('POST', ws('/tasks'), { title: 'Not allowed' }, member.token, 403);
            await request('POST', ws('/tasks'), { title: 'Not allowed' }, viewer.token, 403);
            await request(
              'PATCH',
              ws(`/members/${member.user._id}`),
              { role: 'Team Leader' },
              lead.token,
            );
            const result = await request(
              'POST',
              ws('/tasks'),
              { title: 'Leader created task' },
              member.token,
              201,
            );
            await request('DELETE', ws(`/tasks/${result.item._id}`), {}, member.token);
            await request(
              'PATCH',
              ws(`/members/${member.user._id}`),
              { role: 'Team Member' },
              lead.token,
            );
            await request('PUT', '/users/me', { roles: ['Administrator'] }, member.token, 400);
          },
        );
        await t.test(
          'tasks persist, support checklists and comments, and enforce valid dependencies and assignments',
          async () => {
            ({ item: dependency } = await request(
              'POST',
              ws('/tasks'),
              {
                title: 'Research baseline',
                assignee: member.user._id,
                priority: 'High',
                deadline: '2099-01-10',
              },
              lead.token,
              201,
            ));
            ({ item: task } = await request(
              'POST',
              ws('/tasks'),
              {
                title: 'Build the prototype',
                assignee: member.user._id,
                dependencies: [dependency._id],
                checklist: [{ title: 'Draft design', done: false }],
              },
              lead.token,
              201,
            ));
            await request(
              'PATCH',
              ws(`/tasks/${task._id}`),
              { status: 'Completed' },
              member.token,
              409,
            );
            await request(
              'PATCH',
              ws(`/tasks/${dependency._id}`),
              { dependencies: [task._id] },
              lead.token,
              400,
            );
            await request(
              'PATCH',
              ws(`/tasks/${task._id}`),
              { assignee: outsider.user._id },
              lead.token,
              400,
            );
            await request(
              'PATCH',
              ws(`/tasks/${task._id}`),
              { title: 'Unauthorized rename' },
              member.token,
              403,
            );
            await request(
              'PATCH',
              ws(`/tasks/${dependency._id}`),
              { status: 'Completed' },
              member.token,
            );
            await request(
              'PATCH',
              ws(`/tasks/${task._id}`),
              { status: 'In Progress', checklist: [{ title: 'Draft design', done: true }] },
              member.token,
            );
            await request(
              'POST',
              ws(`/tasks/${task._id}/comment`),
              { text: '@Owner the design is ready' },
              member.token,
              201,
            );
            const data = await load(member.token);
            assert.equal(data.tasks.find((item) => item._id === task._id).comments.length, 1);
            assert.equal(data.tasks.find((item) => item._id === task._id).checklist[0].done, true);
            assert.equal(data.analytics.total, 2);
            assert.equal(data.analytics.completed, 1);
            await request('PATCH', ws(`/tasks/${task._id}`), { status: 'Completed' }, member.token);
          },
        );
        await t.test(
          'concurrent edits reject a stale revision instead of overwriting changes',
          async () => {
            const current = await Task.findById(task._id);
            const results = await Promise.all([
              Task.compareAndUpdate(task._id, current.revision, { description: 'First editor' }),
              Task.compareAndUpdate(task._id, current.revision, { description: 'Second editor' }),
            ]);
            assert.equal(results.filter(Boolean).length, 1);
          },
        );
        await t.test(
          'IDs from another project cannot be read, mutated, attached or assigned as dependencies',
          async () => {
            const result = await request(
              'POST',
              `/projects/${other._id}/workspace/tasks`,
              { title: 'Other private work' },
              outsider.token,
              201,
            );
            await request(
              'PATCH',
              ws(`/tasks/${result.item._id}`),
              { status: 'Completed' },
              lead.token,
              404,
            );
            await request('DELETE', ws(`/tasks/${result.item._id}`), {}, lead.token, 404);
            await request(
              'POST',
              ws('/tasks'),
              { title: 'Cross-project dependency', dependencies: [result.item._id] },
              lead.token,
              400,
            );
          },
        );
        await t.test(
          'milestones, meetings, reminders, notifications and analytics use persisted data',
          async () => {
            ({ item: milestone } = await request(
              'POST',
              ws('/milestones'),
              { title: 'Release review', deadline: '2099-02-01', owner: lead.user._id },
              lead.token,
              201,
            ));
            await request(
              'PATCH',
              ws(`/milestones/${milestone._id}`),
              { completed: true },
              lead.token,
            );
            ({ item: meeting } = await request(
              'POST',
              ws('/meetings'),
              {
                title: 'Planning review',
                startsAt: '2099-01-01T10:00:00Z',
                endsAt: '2099-01-01T11:00:00Z',
                participants: [member.user._id],
                agenda: 'Review research',
              },
              lead.token,
              201,
            ));
            await request(
              'PATCH',
              ws(`/meetings/${meeting._id}`),
              {
                minutes: 'Agreed on design',
                decisions: 'Use the tested approach',
                actionItems: 'Share prototype',
              },
              lead.token,
            );
            assert.equal((await load(member.token)).meetings[0].minutes, 'Agreed on design');
            assert.equal((await load(lead.token)).analytics.completion, 100);
            const before = (await request('GET', '/notifications', undefined, member.token))
              .notifications.length;
            await sendWorkspaceReminders(Date.parse('2099-01-01T09:00:00Z'));
            const after = (await request('GET', '/notifications', undefined, member.token))
              .notifications.length;
            assert.ok(after > before);
            await sendWorkspaceReminders(Date.parse('2099-01-01T09:00:00Z'));
            assert.equal(
              (await request('GET', '/notifications', undefined, member.token)).notifications
                .length,
              after,
            );
            await request('PATCH', ws('/preferences'), { muted: true }, member.token);
            assert.equal((await load(member.token)).muted, true);
            await request('PUT', '/notifications/mark-all-read', {}, member.token);
          },
        );
        await t.test(
          'discussions support replies, helpful votes, accepted answers and moderation',
          async () => {
            ({ item: discussion } = await request(
              'POST',
              ws('/discussions'),
              {
                title: 'Architecture decision',
                text: 'Which design should we choose?',
                category: 'development',
              },
              member.token,
              201,
            ));
            const response = await request(
              'POST',
              ws(`/discussions/${discussion._id}/comment`),
              { text: 'Use the simpler design' },
              lead.token,
              201,
            );
            const replyId = response.item.replies[0]._id;
            await request(
              'POST',
              ws(`/discussions/${discussion._id}/interact`),
              { action: 'vote', replyId },
              member.token,
            );
            await request(
              'POST',
              ws(`/discussions/${discussion._id}/interact`),
              { action: 'accept', replyId },
              member.token,
            );
            await request(
              'POST',
              ws(`/discussions/${discussion._id}/interact`),
              { action: 'pin' },
              member.token,
              403,
            );
            await request(
              'POST',
              ws(`/discussions/${discussion._id}/interact`),
              { action: 'pin' },
              lead.token,
            );
            const data = await load(viewer.token);
            assert.equal(data.discussions[0].acceptedReply, replyId);
            assert.equal(data.discussions[0].replies[0].votes.length, 1);
            await request(
              'POST',
              ws(`/discussions/${discussion._id}/comment`),
              { text: 'Not allowed' },
              viewer.token,
              403,
            );
          },
        );
        await t.test(
          'group chat and direct messages have correct visibility, reply and edit permissions',
          async () => {
            ({ item: message } = await request(
              'POST',
              ws('/chat'),
              { text: 'Hello team', channel: 'general' },
              member.token,
              201,
            ));
            await request(
              'POST',
              ws('/chat'),
              { text: 'Replying with context', channel: 'general', replyTo: message._id },
              lead.token,
              201,
            );
            await request(
              'PATCH',
              ws(`/chat/${message._id}`),
              { text: 'Updated message' },
              member.token,
            );
            await request(
              'POST',
              ws(`/chat/${message._id}/interact`),
              { action: 'react', emoji: '👍' },
              lead.token,
            );
            await request(
              'POST',
              ws('/chat'),
              { text: 'Private conversation', recipient: lead.user._id },
              member.token,
              201,
            );
            assert.ok(
              (await load(lead.token)).chat.some(
                (message) => message.text === 'Private conversation',
              ),
            );
            assert.ok(
              !(await load(viewer.token)).chat.some(
                (message) => message.text === 'Private conversation',
              ),
            );
            const privateId = (await load(lead.token)).chat.find(
              (message) => message.text === 'Private conversation',
            )._id;
            await request(
              'POST',
              ws(`/chat/${privateId}/interact`),
              { action: 'react', emoji: '👍' },
              viewer.token,
              403,
            );
            await request(
              'POST',
              ws('/chat'),
              { text: 'Invalid public reply', channel: 'general', replyTo: privateId },
              member.token,
              400,
            );
            await request(
              'POST',
              ws('/chat'),
              { text: 'Announcement attempt', channel: 'announcements' },
              member.token,
              403,
            );
          },
        );
        await t.test(
          'secure file upload, metadata, versions, previews and membership checks',
          async () => {
            const upload = async (name, contents, fileId, status = 201) => {
              const form = new FormData();
              form.append('file', new Blob([contents]), name);
              form.append('folder', 'Documentation');
              if (fileId) form.append('fileId', fileId);
              const response = await fetch(origin + '/api' + ws('/files/upload'), {
                method: 'POST',
                headers: { Authorization: `Bearer ${member.token}` },
                body: form,
              });
              const result = await response.json();
              assert.equal(response.status, status, JSON.stringify(result));
              return result;
            };
            const pdfV1 = minimalPdf('version one');
            ({ item: file } = await upload('report.pdf', pdfV1));
            assert.ok(!JSON.stringify(file).includes('"key":'));
            pdfV2 = minimalPdf('version two');
            await upload('report.pdf', pdfV2, file._id);
            const notes = await upload('notes.txt', 'A second project document');
            const data = await load(member.token);
            assert.equal(
              data.files.filter((item) => !item.isFolder).length,
              2,
              'both uploaded documents persist in the project list',
            );
            assert.equal(data.files.find((item) => item._id === file._id).versions.length, 2);
            assert.equal(data.files.find((item) => item._id === file._id).versions[0].mime, 'application/pdf');
            assert.equal(data.files.find((item) => item._id === file._id).versions[0].size, Buffer.byteLength(pdfV1));
            assert.equal(data.files.find((item) => item._id === file._id).folder, 'Documentation');
            assert.ok(data.files.find((item) => item._id === file._id).folderId);
            assert.equal(
              (await request('GET', ws(`/files/${file._id}/signed-url`), undefined, member.token)).url,
              null,
              'local tests use the local development adapter instead of pretending to sign S3 URLs',
            );
            await request(
              'PATCH',
              ws(`/files/${file._id}`),
              { description: 'Final project report', tags: ['report'] },
              member.token,
            );
            const download = await fetch(
              origin + '/api' + ws(`/files/${file._id}/download?version=0`),
              { headers: { Authorization: `Bearer ${viewer.token}` } },
            );
            assert.equal(download.status, 200);
            assert.equal(await download.text(), pdfV1.toString());
            const denied = await fetch(origin + '/api' + ws(`/files/${file._id}/download`), {
              headers: { Authorization: `Bearer ${outsider.token}` },
            });
            assert.equal(denied.status, 404);
            await upload('fake.pdf', 'not a pdf', null, 400);
            await upload('program.exe', 'not supported', null, 400);
            const folder = await request(
              'POST',
              ws('/files'),
              { name: 'Notes', isFolder: true },
              member.token,
              201,
            );
            await request(
              'PATCH',
              ws(`/files/${folder.item._id}`),
              { name: 'Meeting Notes' },
              member.token,
            );
            await request('DELETE', ws(`/files/${folder.item._id}`), {}, member.token);
            await request('DELETE', ws(`/files/${notes.item._id}`), {}, member.token);
            assert.equal((await load(viewer.token)).files.some((item) => item._id === notes.item._id), false);
            await request(
              'PATCH',
              ws(`/tasks/${task._id}`),
              { attachments: [file._id] },
              member.token,
            );
          },
        );
        await t.test('GitHub and AI fail clearly when credentials are unavailable', async () => {
          await request(
            'POST',
            ws('/github/authorize'),
            { repository: 'team/project' },
            lead.token,
            503,
          );
          await request(
            'POST',
            ws('/ai'),
            { mode: 'plan', prompt: 'Plan this project' },
            lead.token,
            503,
          );
          assert.equal(
            (await request('GET', ws('/github'), undefined, member.token)).connected,
            false,
          );
        });
        await t.test(
          'GitHub OAuth verifies state, encrypts credentials and returns only repository metadata',
          async () => {
            process.env.GITHUB_CLIENT_ID = 'test-client';
            process.env.GITHUB_CLIENT_SECRET = 'test-secret';
            process.env.GITHUB_CALLBACK_URL = origin + '/api/workspace/github/callback';
            process.env.INTEGRATION_ENCRYPTION_KEY = '11'.repeat(32);
            const originalFetch = globalThis.fetch;
            globalThis.fetch = async (url, options) => {
              const value = String(url);
              if (value === 'https://github.com/login/oauth/access_token')
                return Response.json({ access_token: 'server-only-test-token' });
              if (value.startsWith('https://api.github.com/repos/team/project')) {
                if (value.endsWith('/team/project'))
                  return Response.json({
                    full_name: 'team/project',
                    description: 'Test repository',
                    html_url: 'https://github.com/team/project',
                  });
                return Response.json([]);
              }
              return originalFetch(url, options);
            };
            try {
              const auth = await request(
                'POST',
                ws('/github/authorize'),
                { repository: 'team/project' },
                lead.token,
              );
              const state = new URL(auth.url).searchParams.get('state');
              const callback = await originalFetch(
                origin +
                  '/api/workspace/github/callback?code=test-code&state=' +
                  encodeURIComponent(state),
                { redirect: 'manual' },
              );
              assert.equal(callback.status, 302);
              const integration = await request('GET', ws('/github'), undefined, member.token);
              assert.equal(integration.repository.name, 'team/project');
              const { Integration } = await import('../workspace/models.js');
              const saved = await Integration.findOne({ project: project._id });
              assert.ok(!saved.encryptedToken.includes('server-only-test-token'));
              const replay = await originalFetch(
                origin +
                  '/api/workspace/github/callback?code=test-code&state=' +
                  encodeURIComponent(state),
                { redirect: 'manual' },
              );
              assert.equal(replay.status, 400);
              await request('DELETE', ws('/github'), {}, lead.token);
            } finally {
              globalThis.fetch = originalFetch;
              delete process.env.GITHUB_CLIENT_ID;
              delete process.env.GITHUB_CLIENT_SECRET;
              delete process.env.GITHUB_CALLBACK_URL;
              delete process.env.INTEGRATION_ENCRYPTION_KEY;
            }
          },
        );
        await t.test(
          'private projects are excluded from public and unrelated-user endpoints',
          async () => {
            await request('PATCH', ws('/settings'), { visibility: 'Private' }, lead.token);
            assert.ok(
              !(await request('GET', '/projects')).projects.some(
                (item) => item._id === project._id,
              ),
            );
            assert.ok(
              (await request('GET', '/projects', undefined, member.token)).projects.some(
                (item) => item._id === project._id,
              ),
            );
            await request('GET', `/projects/${project._id}`, undefined, outsider.token, 404);
            await request('GET', `/projects/${project._id}`, undefined, member.token);
            await request('POST', `/projects/${project._id}/join`, {}, outsider.token, 403);
          },
        );
        await t.test(
          'live transport authenticates connections and rejects nonmembers',
          async () => {
            const connect = async (token) => {
              const socket = io(origin, {
                path: '/api/workspace-socket',
                auth: { token },
                transports: ['polling'],
                forceNew: true,
              });
              clients.push(socket);
              await once(socket, 'connect');
              return socket;
            };
            const memberSocket = await connect(member.token),
              outsiderSocket = await connect(outsider.token);
            const join = (socket, id) =>
              new Promise((resolve) => socket.emit('workspace:join', id, resolve));
            assert.equal((await join(memberSocket, project._id)).success, true);
            assert.equal((await join(outsiderSocket, project._id)).success, false);
            const update = once(memberSocket, 'workspace:changed');
            await request(
              'PATCH',
              ws(`/tasks/${task._id}`),
              { description: 'Updated in real time' },
              lead.token,
            );
            await update;
          },
        );
        await t.test(
          'publishing requires owner confirmation, completed status and public visibility',
          async () => {
            const showcase = {
              description: 'Our project',
              problem: 'A real problem',
              objectives: 'A clear objective',
              report: file._id,
            };
            await request('POST', ws('/showcase'), { confirm: true, showcase }, lead.token, 400);
            await request(
              'PATCH',
              ws('/settings'),
              { status: 'Completed', visibility: 'Public' },
              lead.token,
            );
            await request('POST', ws('/showcase'), { confirm: false, showcase }, lead.token, 400);
            await request('POST', ws('/showcase'), { confirm: true, showcase }, member.token, 403);
            await request('POST', ws('/showcase'), { confirm: true, showcase }, lead.token);
            const detail = await request('GET', `/projects/${project._id}`);
            assert.ok(detail.project.publishedAt);
            assert.equal(detail.project.showcase.credits.length, 3);
            const publicFile = await fetch(
              origin + `/api/projects/${project._id}/showcase/${file._id}`,
            );
            assert.equal(publicFile.status, 200);
            assert.equal(await publicFile.text(), pdfV2.toString());
            await request('PATCH', ws('/settings'), { visibility: 'Private' }, lead.token);
            assert.equal((await load(lead.token)).project.publishedAt, null);
            assert.equal(
              (await fetch(origin + `/api/projects/${project._id}/showcase/${file._id}`)).status,
              404,
            );
          },
        );
        await t.test(
          'archiving blocks writes; membership removal revokes access; ownership can transfer',
          async () => {
            await request('PATCH', ws('/settings'), { status: 'Archived' }, lead.token);
            await request('POST', ws('/chat'), { text: 'No longer writable' }, member.token, 409);
            await request('PATCH', ws('/settings'), { status: 'Active' }, lead.token);
            await request('DELETE', ws(`/members/${viewer.user._id}`), {}, lead.token);
            await request('GET', ws(''), undefined, viewer.token, 404);
            await request('POST', ws('/transfer'), { userId: member.user._id }, lead.token);
            assert.equal((await load(member.token)).role, 'Project Owner');
            assert.equal((await load(lead.token)).role, 'Team Leader');
            await request('PATCH', ws('/settings'), { title: 'Old owner denied' }, lead.token, 403);
          },
        );
        await t.test(
          'deletion requires confirmation and removes workspace data and file content',
          async () => {
            await request(
              'DELETE',
              ws('/project'),
              { confirmTitle: 'incorrect' },
              member.token,
              400,
            );
            await request('DELETE', ws('/project'), { confirmTitle: project.title }, member.token);
            await request('GET', ws(''), undefined, member.token, 404);
            assert.equal((await Task.find({ project: project._id })).length, 0);
          },
        );
      } finally {
        clients.forEach((client) => client.disconnect());
        if (realtime) await new Promise((resolve) => realtime.close(resolve));
        if (server?.listening) await new Promise((resolve) => server.close(resolve));
        if (mongo) {
          await mongoose.disconnect();
          await mongo.stop();
        }
      }
    },
  );
}
