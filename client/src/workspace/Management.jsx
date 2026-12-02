import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Github,
  ExternalLink,
  ShieldCheck,
  Copy,
  UserPlus,
  Sparkles,
  Send,
  Trash2,
  Archive,
  Check,
} from 'lucide-react';
import { PageTitle, AddButton, Editor, Empty, Confirm, Dialog, Avatar, dateLabel } from './common';
import { projectAPI } from '../services/api';
import { saveBlob } from './api';
export function Team({ data, user, api, act, owner }) {
  const [invite, setInvite] = useState(false),
    [inviteUrl, setInviteUrl] = useState(''),
    [invitations, setInvitations] = useState([]),
    [confirm, setConfirm] = useState(null);
  const loadInvites = () => {
    if (owner)
      api
        .send('GET', '/invitations')
        .then((result) => setInvitations(result.invitations))
        .catch(() => {});
  };
  useEffect(loadInvites, [owner, data.project._id]);
  const runConfirm = () =>
    act(async () => {
      if (confirm.type === 'remove') await api.send('DELETE', `/members/${confirm.member._id}`);
      else await api.send('POST', '/transfer', { userId: confirm.member._id });
    }, true);
  return (
    <>
      <PageTitle
        title="Team management"
        description="The right people, with clear responsibilities."
      >
        {owner && <AddButton onClick={() => setInvite(true)}>Invite member</AddButton>}
      </PageTitle>
      <div className="ws-card ws-table-wrap">
        <table className="ws-table">
          <thead>
            <tr>
              <th>Team member</th>
              <th>Presence</th>
              <th>Workspace role</th>
              <th>Manage</th>
            </tr>
          </thead>
          <tbody>
            {data.members.map((member) => (
              <tr key={member._id}>
                <td>
                  <div className="ws-member">
                    <Avatar member={member} />
                    <strong>
                      {member.name}
                      {member._id === user._id ? ' (you)' : ''}
                    </strong>
                  </div>
                </td>
                <td>
                  <span
                    className={`ws-presence ${data.online.includes(member._id) ? 'online' : ''}`}
                  />
                  {data.online.includes(member._id) ? 'Online' : 'Offline'}
                </td>
                <td>
                  {owner && member.role !== 'Project Owner' ? (
                    <select
                      aria-label={`Role for ${member.name}`}
                      value={member.role}
                      onChange={(event) =>
                        act(() =>
                          api.send('PATCH', `/members/${member._id}`, { role: event.target.value }),
                        )
                      }
                    >
                      {['Team Leader', 'Team Member', 'Viewer'].map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  ) : (
                    member.role
                  )}
                </td>
                <td>
                  {owner && member.role !== 'Project Owner' && (
                    <div className="ws-actions">
                      <button
                        className="ws-link"
                        onClick={() => setConfirm({ type: 'transfer', member })}
                      >
                        Transfer ownership
                      </button>
                      <button
                        className="ws-icon"
                        aria-label={`Remove ${member.name}`}
                        onClick={() => setConfirm({ type: 'remove', member })}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ws-notice">
        <ShieldCheck size={19} />
        <div>
          Owners manage settings and membership. Leaders manage project work. Members complete
          assigned work and collaborate. Viewers have read-only access. These permissions are
          enforced by the API.
        </div>
      </div>
      {owner && (
        <div className="ws-grid-2">
          <section className="ws-card">
            <h3>Join requests</h3>
            {data.project.joinRequests
              ?.filter((item) => item.status === 'Pending')
              .map((request) => (
                <div className="ws-list-row" key={request._id}>
                  <div>
                    <strong>
                      {data.applicants?.find((person) => person._id === request.user)?.name ||
                        'Project applicant'}
                    </strong>
                    <p>{request.message}</p>
                  </div>
                  <div className="ws-actions">
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        act(() =>
                          projectAPI.handleJoinRequest(data.project._id, request._id, 'accept'),
                        )
                      }
                    >
                      Accept
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        act(() =>
                          projectAPI.handleJoinRequest(data.project._id, request._id, 'reject'),
                        )
                      }
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            {!data.project.joinRequests?.some((item) => item.status === 'Pending') && (
              <Empty title="No pending requests">New project applicants will appear here.</Empty>
            )}
          </section>
          <section className="ws-card">
            <h3>Invitations</h3>
            {invitations.map((item) => (
              <div className="ws-list-row" key={item._id}>
                <div>
                  <strong>{item.email || 'Anyone with this invitation'}</strong>
                  <p>
                    {item.role} ·{' '}
                    {item.revoked
                      ? 'Revoked'
                      : item.usedAt
                        ? 'Accepted'
                        : `Expires ${dateLabel(item.expiresAt)}`}
                  </p>
                </div>
                {!item.revoked && !item.usedAt && (
                  <button
                    className="ws-link"
                    onClick={() =>
                      act(async () => {
                        await api.send('DELETE', `/invitations/${item._id}`);
                        loadInvites();
                      })
                    }
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
            {!invitations.length && <p>No invitations yet.</p>}
          </section>
        </div>
      )}
      {invite && (
        <Editor
          title="Invite a teammate"
          fields={[
            {
              key: 'email',
              label: 'Invitee email (optional)',
              type: 'email',
              hint: 'An email invitation is restricted to this account. Leaving it empty creates a single-use invitation link.',
            },
            {
              key: 'role',
              label: 'Role',
              options: ['Team Leader', 'Team Member', 'Viewer'],
              required: true,
            },
          ]}
          initial={{ role: 'Team Member' }}
          onClose={() => setInvite(false)}
          saveLabel="Create invitation"
          onSave={(values) =>
            act(async () => {
              const result = await api.send('POST', '/invitations', values);
              setInviteUrl(`${window.location.origin}/projects/invitations/${result.token}`);
              loadInvites();
            }, true)
          }
        />
      )}
      {inviteUrl && (
        <Dialog title="Invitation ready" onClose={() => setInviteUrl('')}>
          <div className="ws-form">
            <p>Share this single-use link with your teammate. It expires in seven days.</p>
            <input
              readOnly
              aria-label="Invitation link"
              value={inviteUrl}
              onFocus={(event) => event.target.select()}
            />
            <button
              className="btn btn-primary"
              onClick={() => navigator.clipboard.writeText(inviteUrl)}
            >
              <Copy size={16} />
              Copy link
            </button>
          </div>
        </Dialog>
      )}
      {confirm && (
        <Confirm
          title={
            confirm.type === 'transfer' ? 'Transfer project ownership?' : 'Remove team member?'
          }
          onClose={() => setConfirm(null)}
          onConfirm={runConfirm}
        >
          {confirm.type === 'transfer'
            ? `${confirm.member.name} will receive full control. You will become a team leader.`
            : `${confirm.member.name} will lose access to this workspace.`}
        </Confirm>
      )}
    </>
  );
}
export function GitHubPanel({ data, api, act, owner }) {
  const [github, setGithub] = useState(null),
    [error, setError] = useState(''),
    [repository, setRepository] = useState(
      data.project.githubUrl?.replace('https://github.com/', '') || '',
    ),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    api
      .send('GET', '/github')
      .then((value) => {
        if (alive) setGithub(value);
      })
      .catch((error) => {
        if (alive) setError(error.message);
      });
    return () => {
      alive = false;
    };
  }, [data.project._id]);
  return (
    <>
      <PageTitle
        title="GitHub integration"
        description="Bring code activity into the project conversation."
      />
      {!data.integrations.github && (
        <div className="ws-notice">
          GitHub OAuth is not configured. Add the backend credentials described in
          WORKSPACE_SETUP.md to enable secure authorization.
        </div>
      )}
      {error && (
        <p className="ws-error" role="alert">
          {error}
        </p>
      )}
      {owner && (
        <form
          className="ws-card ws-form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            act(async () => {
              try {
                const result = await api.send('POST', '/github/authorize', { repository });
                window.location.assign(result.url);
              } finally {
                setBusy(false);
              }
            });
          }}
        >
          <label>
            Repository (owner/name)
            <input
              required
              value={repository}
              pattern="[\w.-]+/[\w.-]+"
              placeholder="your-team/your-project"
              onChange={(event) => setRepository(event.target.value)}
            />
          </label>
          <p>
            Authorize with GitHub to connect a repository. Access tokens are encrypted and stored
            only on the backend.
          </p>
          <div className="ws-actions">
            <button className="btn btn-primary" disabled={busy || !data.integrations.github}>
              <Github size={17} />
              {busy ? 'Connecting…' : 'Authorize with GitHub'}
            </button>
            {github?.connected && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() =>
                  act(async () => {
                    await api.send('DELETE', '/github');
                    setGithub({ connected: false });
                  })
                }
              >
                Disconnect
              </button>
            )}
          </div>
        </form>
      )}
      {github?.connected ? (
        <>
          <section className="ws-card">
            <div className="ws-between">
              <h3>{github.repository.name}</h3>
              <a
                className="btn btn-ghost"
                href={github.repository.url}
                target="_blank"
                rel="noreferrer"
              >
                Open repository <ExternalLink size={15} />
              </a>
            </div>
            <p>{github.repository.description}</p>
            <h4>Branches</h4>
            <div className="ws-tags">
              {github.branches.map((branch) => (
                <span key={branch.name}>{branch.name}</span>
              ))}
            </div>
            <h4>Contributors</h4>
            <div className="ws-tags">
              {github.contributors.map((person) => (
                <a key={person.name} href={person.url} target="_blank" rel="noreferrer">
                  {person.name}
                </a>
              ))}
            </div>
          </section>
          <div className="ws-grid-2">
            {[
              ['Recent commits', github.commits],
              ['Pull requests', github.pulls],
              ['Issues', github.issues],
            ].map(([title, items]) => (
              <section className="ws-card" key={title}>
                <h3>{title}</h3>
                {items.map((item) => (
                  <a
                    className="ws-list-row"
                    key={item.sha || item.number}
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <div>
                      <strong>{item.message || `#${item.number} ${item.title}`}</strong>
                      <small>{item.date ? new Date(item.date).toLocaleString() : item.state}</small>
                    </div>
                    <ExternalLink size={15} />
                  </a>
                ))}
                {!items.length && <p>No activity available.</p>}
              </section>
            ))}
          </div>
        </>
      ) : (
        <div className="ws-card">
          <Empty title="Connect the work and the code">
            Repository details, branches, commits, issues and pull requests appear after
            authorization.
          </Empty>
        </div>
      )}
    </>
  );
}
export function Assistant({ data, api, act, write, manage }) {
  const [assignments, setAssignments] = useState({});
  const [mode, setMode] = useState('plan'),
    [prompt, setPrompt] = useState(''),
    [result, setResult] = useState(null),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState({});
  const options = {
    plan: 'Project planner',
    tasks: 'Task generator',
    documentation: 'Documentation assistant',
    research: 'Research assistant',
    code: 'Code explainer',
    summary: 'Progress summary',
    presentation: 'Presentation outline',
  };
  const generate = (event) => {
    event.preventDefault();
    setBusy(true);
    setResult(null);
    act(async () => {
      try {
        const response = await api.send('POST', '/ai', { mode, prompt });
        setResult(response);
        setSelected({});
        setAssignments(
          Object.fromEntries(
            (response.draft?.tasks || []).map((task, index) => [
              index,
              data.members.some((member) => member._id === task.suggestedAssigneeId)
                ? task.suggestedAssigneeId
                : '',
            ]),
          ),
        );
      } finally {
        setBusy(false);
      }
    });
  };
  return (
    <>
      <PageTitle
        title="AI project assistant"
        description="Draft, explore, and plan. Your team stays in control."
      />
      {!data.integrations.ai && (
        <div className="ws-notice">
          <Sparkles size={20} />
          <div>
            AI is not configured. Set AI_GATEWAY_API_KEY and AI_MODEL on the backend. Your project
            data is not sent to an AI service until you submit a request with credentials
            configured.
          </div>
        </div>
      )}
      <div className="ws-grid-2">
        <form className="ws-card ws-form" onSubmit={generate}>
          <label>
            How can the assistant help?
            <select value={mode} onChange={(event) => setMode(event.target.value)}>
              {Object.entries(options).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Your request
            <textarea
              required
              rows={10}
              value={prompt}
              maxLength={12000}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="Describe the outcome, constraints, and context…"
            />
          </label>
          <small>
            The assistant receives this request and the project's description, task status and
            milestone dates. Review generated content for accuracy.
          </small>
          <button className="btn btn-primary" disabled={busy || !write || !data.integrations.ai}>
            <Sparkles size={16} />
            {busy ? 'Generating draft…' : 'Generate draft'}
          </button>
        </form>
        <section className="ws-card">
          {!result ? (
            <Empty title="A little help with the next step">
              Choose a mode and tell the assistant what you need.
            </Empty>
          ) : result.draft ? (
            <>
              <h3>Review suggested tasks</h3>
              <p>Select tasks to approve. Each task is saved only after you choose to add it.</p>
              {result.draft.tasks.map((task, index) => (
                <label className="ws-draft-task" key={index}>
                  <input
                    type="checkbox"
                    checked={!!selected[index]}
                    onChange={(event) =>
                      setSelected({ ...selected, [index]: event.target.checked })
                    }
                  />
                  <div>
                    <strong>{task.title}</strong>
                    <p>{task.description}</p>
                    <small>{task.priority}</small>
                    <select
                      aria-label={`Assign suggested task ${index + 1}`}
                      value={assignments[index] || ''}
                      onChange={(event) =>
                        setAssignments({ ...assignments, [index]: event.target.value })
                      }
                    >
                      <option value="">Unassigned</option>
                      {data.members.map((member) => (
                        <option key={member._id} value={member._id}>
                          {member.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </label>
              ))}
              {manage && (
                <button
                  className="btn btn-primary"
                  disabled={!Object.values(selected).some(Boolean)}
                  onClick={() =>
                    act(async () => {
                      for (const [index, task] of result.draft.tasks.entries())
                        if (selected[index]) {
                          await api.send('POST', '/tasks', {
                            title: task.title,
                            description: task.description,
                            priority: task.priority,
                            assignee: assignments[index] || null,
                          });
                          setSelected((value) => ({ ...value, [index]: false }));
                        }
                      setResult(null);
                    })
                  }
                >
                  Approve and add selected tasks
                </button>
              )}
            </>
          ) : (
            <>
              <div className="ws-between">
                <h3>Draft for review</h3>
                <button
                  className="ws-link"
                  onClick={() =>
                    saveBlob(new Blob([result.text], { type: 'text/plain' }), 'project-draft.txt')
                  }
                >
                  Download draft
                </button>
              </div>
              <pre className="ws-ai-result">{result.text}</pre>
            </>
          )}
        </section>
      </div>
    </>
  );
}
export function Settings({ data, api, act, owner }) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false),
    [deleting, setDeleting] = useState(false),
    [archive, setArchive] = useState(false),
    [publish, setPublish] = useState(false),
    [review, setReview] = useState(null),
    [confirmText, setConfirmText] = useState('');
  const project = data.project;
  const fields = [
    { key: 'title', label: 'Project title', required: true },
    { key: 'description', label: 'Project description', type: 'textarea', required: true },
    { key: 'coverImage', label: 'Cover image URL', type: 'url' },
    { key: 'technologies', label: 'Technologies (comma separated)' },
    { key: 'startDate', label: 'Start date', type: 'date' },
    { key: 'deadline', label: 'Project deadline', type: 'date' },
    {
      key: 'visibility',
      label: 'Visibility',
      options: ['Public', 'Private', 'Invite Only'],
      required: true,
    },
    {
      key: 'status',
      label: 'Status',
      options: ['Active', 'Completed', 'Archived'],
      required: true,
    },
  ];
  const showcaseFields = [
    { key: 'description', label: 'Showcase description', type: 'textarea', required: true },
    { key: 'problem', label: 'Problem statement', type: 'textarea', required: true },
    { key: 'objectives', label: 'Objectives', type: 'textarea', required: true },
    { key: 'achievements', label: 'Achievements', type: 'textarea' },
    { key: 'screenshots', label: 'Screenshot URLs (one per line)', type: 'textarea' },
    { key: 'video', label: 'Demo video URL', type: 'url' },
    { key: 'liveUrl', label: 'Live deployment URL', type: 'url' },
    {
      key: 'report',
      label: 'Public final report',
      options: data.files
        .filter((file) => !file.isFolder)
        .map((file) => ({ value: file._id, label: file.name })),
    },
    {
      key: 'presentation',
      label: 'Public presentation',
      options: data.files
        .filter((file) => !file.isFolder && file.name.toLowerCase().endsWith('.pdf'))
        .map((file) => ({ value: file._id, label: file.name })),
    },
  ];
  return (
    <>
      <PageTitle
        title="Project settings"
        description="Shape the project, its visibility, and its final handoff."
      />
      <div className="ws-grid-2">
        <section className="ws-card ws-form">
          <h3>Project information</h3>
          <dl className="ws-details">
            <dt>Visibility</dt>
            <dd>{project.visibility || 'Public'}</dd>
            <dt>Status</dt>
            <dd>{project.status}</dd>
            <dt>Start date</dt>
            <dd>{dateLabel(project.startDate)}</dd>
            <dt>Deadline</dt>
            <dd>{dateLabel(project.deadline)}</dd>
            <dt>Your role</dt>
            <dd>{data.role}</dd>
          </dl>
          {owner && (
            <button className="btn btn-primary" onClick={() => setEditing(true)}>
              Edit project details
            </button>
          )}
        </section>
        <section className="ws-card ws-form">
          <h3>Notifications</h3>
          <p>
            Receive in-app updates for assignments, messages, comments, files, meetings and upcoming
            deadlines.
          </p>
          <label className="ws-check">
            <input
              type="checkbox"
              checked={!data.muted}
              onChange={(event) =>
                act(() => api.send('PATCH', '/preferences', { muted: !event.target.checked }))
              }
            />
            Notify me about this project
          </label>
        </section>
      </div>
      {owner && (
        <>
          <section className="ws-card ws-form">
            <h3>Publish the finished project</h3>
            <p>
              Prepare a showcase with the problem, outcomes, screenshots, team credits and final
              deliverables. Only a completed project with Public visibility can be published.
              Selected report files become publicly downloadable.
            </p>
            <div className="ws-actions">
              <button
                className="btn btn-primary"
                onClick={() => setPublish(true)}
                disabled={project.visibility !== 'Public' || project.status !== 'Completed'}
              >
                Prepare showcase
              </button>
              {project.publishedAt && (
                <button
                  className="btn btn-ghost"
                  onClick={() => act(() => api.send('DELETE', '/showcase'))}
                >
                  Unpublish showcase
                </button>
              )}
            </div>
          </section>
          <section className="ws-card ws-danger-zone">
            <h3>Project lifecycle</h3>
            <p>
              Archive keeps project data and makes the workspace read-only. Deletion permanently
              removes project records and files.
            </p>
            <div className="ws-actions">
              <button className="btn btn-ghost" onClick={() => setArchive(true)}>
                <Archive size={16} />
                {project.status === 'Archived' ? 'Restore project' : 'Archive project'}
              </button>
              <button className="btn btn-ghost ws-danger" onClick={() => setDeleting(true)}>
                <Trash2 size={16} />
                Delete project
              </button>
            </div>
          </section>
        </>
      )}
      {editing && (
        <Editor
          title="Edit project"
          fields={fields}
          initial={{
            ...project,
            visibility: project.visibility || 'Public',
            technologies: (project.technologies || []).join(', '),
          }}
          onClose={() => setEditing(false)}
          onSave={(values) =>
            act(
              () =>
                api.send(
                  'PATCH',
                  '/settings',
                  Object.fromEntries(
                    fields.map((field) => [
                      field.key,
                      field.key === 'technologies'
                        ? values.technologies
                            .split(',')
                            .map((value) => value.trim())
                            .filter(Boolean)
                        : values[field.key] || '',
                    ]),
                  ),
                ),
              true,
            )
          }
        />
      )}
      {archive && (
        <Confirm
          title={project.status === 'Archived' ? 'Restore project?' : 'Archive project?'}
          onClose={() => setArchive(false)}
          onConfirm={() =>
            act(
              () =>
                api.send('PATCH', '/settings', {
                  status: project.status === 'Archived' ? 'Active' : 'Archived',
                }),
              true,
            )
          }
        >
          The project data will be retained.
        </Confirm>
      )}
      {deleting && (
        <Dialog title="Permanently delete project" onClose={() => setDeleting(false)}>
          <form
            className="ws-form"
            onSubmit={(event) => {
              event.preventDefault();
              act(async () => {
                await api.send('DELETE', '/project', { confirmTitle: confirmText });
                navigate('/projects');
              });
            }}
          >
            <p>
              Type <strong>{project.title}</strong> to confirm. This removes the project and all
              workspace files.
            </p>
            <label>
              Project title
              <input
                required
                value={confirmText}
                onChange={(event) => setConfirmText(event.target.value)}
              />
            </label>
            <button className="btn btn-primary" disabled={confirmText !== project.title}>
              Delete permanently
            </button>
          </form>
        </Dialog>
      )}
      {publish && (
        <Editor
          title="Prepare public showcase"
          fields={showcaseFields}
          initial={{
            ...project.showcase,
            description: project.showcase?.description || project.description,
            screenshots: (project.showcase?.screenshots || []).join('\n'),
          }}
          onClose={() => setPublish(false)}
          saveLabel="Review showcase"
          onSave={(values) => {
            setReview({
              ...values,
              screenshots: (values.screenshots || '')
                .split('\n')
                .map((value) => value.trim())
                .filter(Boolean),
              report: values.report || null,
              presentation: values.presentation || null,
            });
          }}
        />
      )}
      {review && (
        <Dialog wide title="Review before publishing" onClose={() => setReview(null)}>
          <div className="ws-form">
            <span className="ws-kicker">Public showcase</span>
            <h2>{project.title}</h2>
            <p>{review.description}</p>
            {[
              ['Problem', review.problem],
              ['Objectives', review.objectives],
              ['Achievements', review.achievements],
            ].map(([label, value]) => (
              <section key={label}>
                <h4>{label}</h4>
                <p className="ws-pre">{value}</p>
              </section>
            ))}
            <div className="ws-showcase-images">
              {review.screenshots.map((url) => (
                <img key={url} src={url} alt="Project screenshot" />
              ))}
            </div>
            <p>Team credits: {data.members.map((member) => member.name).join(', ')}</p>
            <p>
              Selected final report and presentation will be public. Confirm that your team has
              permission to publish this content.
            </p>
            <button
              className="btn btn-primary"
              onClick={() =>
                act(async () => {
                  await api.send('POST', '/showcase', { confirm: true, showcase: review });
                  setReview(null);
                })
              }
            >
              Confirm and publish project
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
