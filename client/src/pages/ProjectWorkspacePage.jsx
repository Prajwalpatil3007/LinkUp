import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Link, useParams, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  LayoutDashboard,
  KanbanSquare,
  Flag,
  MessageSquare,
  MessagesSquare,
  FolderOpen,
  Github,
  CalendarDays,
  BarChart3,
  Sparkles,
  Users,
  Settings as SettingsIcon,
  Menu,
  X,
  Bell,
  FolderKanban,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { firebaseAuth } from '../services/firebase';
import { useToast } from '../context/ToastContext';
import { useNotifications } from '../context/NotificationContext';
import apiClient from '../services/api';
import { workspaceAPI } from '../workspace/api';
import { Avatar, dateLabel, Empty } from '../workspace/common';
import { Overview, Analytics } from '../workspace/Overview';
import Tasks from '../workspace/Tasks';
import { TeamChat, Discussions } from '../workspace/Collaboration';
import { Files, Timeline, Meetings } from '../workspace/Planning';
import { Team, Settings, Assistant, GitHubPanel } from '../workspace/Management';
import '../workspace/workspace.css';
const modules = [
  ['overview', 'Overview', LayoutDashboard],
  ['tasks', 'Tasks', KanbanSquare],
  ['timeline', 'Timeline & milestones', Flag],
  ['discussions', 'Discussions', MessageSquare],
  ['chat', 'Team chat', MessagesSquare],
  ['files', 'Files & documents', FolderOpen],
  ['github', 'GitHub integration', Github],
  ['meetings', 'Meetings', CalendarDays],
  ['analytics', 'Analytics', BarChart3],
  ['assistant', 'AI project assistant', Sparkles],
  ['team', 'Team management', Users],
  ['settings', 'Project settings', SettingsIcon],
];
export default function ProjectWorkspacePage() {
  const { id, module = 'overview' } = useParams();
  const { user } = useAuth();
  const { addToast } = useToast();
  const notification = useNotifications();
  const api = useMemo(() => workspaceAPI(id), [id]);
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [menu, setMenu] = useState(false),
    [live, setLive] = useState(false),
    [notifications, setNotifications] = useState(false),
    [pending, setPending] = useState(0);
  const base = `/projects/${id}/workspace`;
  const refresh = useCallback(async () => {
    try {
      const result = await api.load();
      setData(result);
      setError('');
    } catch (error) {
      setError(error.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    setLoading(true);
    setData(null);
    refresh();
  }, [refresh]);
  useEffect(() => {
    setMenu(false);
  }, [module]);
  useEffect(() => {
    if (!data) return;
    const apiUrl = new URL(apiClient.defaults.baseURL, window.location.origin);
    const origin = import.meta.env.VITE_REALTIME_URL || apiUrl.origin;
    let timer;
    let socket;
    let cancelled = false;
    firebaseAuth?.currentUser?.getIdToken().then((token) => {
      if (cancelled || !token) return;
      socket = io(origin, { path: '/api/workspace-socket', auth: { token }, transports: ['polling'], autoConnect: true });
      socket.on('connect', () => socket.emit('workspace:join', id, (result) => {
        setLive(!!result?.success);
        refresh();
      }));
      socket.on('workspace:changed', () => {
        clearTimeout(timer);
        timer = setTimeout(() => { refresh(); notification.fetchNotifications(); }, 150);
      });
      socket.on('workspace:presence', () => { clearTimeout(timer); timer = setTimeout(refresh, 150); });
      socket.on('disconnect', () => setLive(false));
      socket.on('connect_error', () => setLive(false));
    }).catch(() => setLive(false));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      socket?.disconnect();
      setLive(false);
    };
  }, [id, !!data, refresh]);
  // Poll as a fallback when a proxy interrupts the live transport.
  useEffect(() => {
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [refresh]);
  const act = async (operation, rethrow = false) => {
    setPending((count) => count + 1);
    try {
      const result = await operation();
      await refresh();
      notification.fetchNotifications();
      return result;
    } catch (error) {
      if (rethrow) throw error;
      addToast(error.message, 'error');
    } finally {
      setPending((count) => count - 1);
    }
  };
  if (loading)
    return (
      <div className="ws-loading" role="status">
        Opening your project workspace…
      </div>
    );
  if (error || !data)
    return (
      <div className="ws-loading">
        <h2>Workspace unavailable</h2>
        <p role="alert">{error}</p>
        <button className="btn btn-primary" onClick={refresh}>
          Retry
        </button>
        <Link to="/projects">Back to Projects</Link>
      </div>
    );
  const owner = data.role === 'Project Owner',
    manage =
      ['Project Owner', 'Team Leader'].includes(data.role) && data.project.status !== 'Archived',
    write = data.role !== 'Viewer' && data.project.status !== 'Archived';
  const props = { data, api, act, user, owner, manage, write, base };
  const views = {
    overview: Overview,
    tasks: Tasks,
    timeline: Timeline,
    discussions: Discussions,
    chat: TeamChat,
    files: Files,
    github: GitHubPanel,
    meetings: Meetings,
    analytics: Analytics,
    assistant: Assistant,
    team: Team,
    settings: Settings,
  };
  const View = views[module];
  const projectNotifications = notification.notifications.filter((item) =>
    item.link?.startsWith(base),
  );
  return (
    <div className="ws-shell">
      <aside className={`ws-sidebar ${menu ? 'is-open' : ''}`}>
        <Link to="/projects" className="ws-brand">
          <FolderKanban size={23} />
          <span>
            LinkUp <strong>Workspace</strong>
          </span>
        </Link>
        <div className="ws-sidebar-project">
          <span className="ws-project-initial">{data.project.title.slice(0, 1)}</span>
          <div>
            <strong>{data.project.title}</strong>
            <small>{data.project.category}</small>
          </div>
        </div>
        <nav aria-label="Project workspace">
          {modules.map(([slug, label, Icon]) => (
            <NavLink
              key={slug}
              to={slug === 'overview' ? base : `${base}/${slug}`}
              end={slug === 'overview'}
              onClick={() => setMenu(false)}
            >
              <Icon size={18} />
              <span>{label}</span>
              {slug === 'tasks' && <small>{data.analytics.pending}</small>}
            </NavLink>
          ))}
        </nav>
        <div className="ws-sidebar-bottom">
          <Avatar member={data.members.find((member) => member._id === user._id)} />
          <div>
            <strong>{user.name}</strong>
            <small>{data.role}</small>
          </div>
        </div>
      </aside>
      <div className="ws-main">
        <header className="ws-topbar">
          <div className="ws-actions">
            <button
              className="ws-icon ws-menu-toggle"
              onClick={() => setMenu(!menu)}
              aria-label="Toggle workspace navigation"
              aria-expanded={menu}
            >
              {menu ? <X size={20} /> : <Menu size={20} />}
            </button>
            <Link to="/projects">Projects</Link>
            <span>/</span>
            <strong>{data.project.title}</strong>
          </div>
          <div className="ws-actions">
            <span className="ws-live">
              <span className={`ws-presence ${live ? 'online' : ''}`} />
              {live ? 'Live' : 'Syncing periodically'}
            </span>
            <button
              className="ws-icon ws-bell"
              aria-label="Project notifications"
              onClick={() => setNotifications(!notifications)}
            >
              <Bell size={19} />
              {projectNotifications.some((item) => !item.read) && <i />}
            </button>
          </div>
        </header>
        <div className="ws-context-bar">
          <span className="ws-status">{data.project.status}</span>
          <span>{data.role}</span>
          <span>Deadline: {dateLabel(data.project.deadline)}</span>
          <div className="ws-avatar-stack">
            {data.members.slice(0, 5).map((member) => (
              <Avatar key={member._id} member={member} />
            ))}
            <small>{data.members.length} members</small>
          </div>
          {pending > 0 && <span role="status">Saving…</span>}
        </div>
        {notifications && (
          <section className="ws-notification-panel">
            <div className="ws-between">
              <h3>Project notifications</h3>
              <button className="ws-link" onClick={notification.markAllAsRead}>
                Mark all as read
              </button>
            </div>
            {projectNotifications.map((item) => (
              <button
                className={`ws-notification ${!item.read ? 'unread' : ''}`}
                key={item._id}
                onClick={() => notification.markAsRead(item._id)}
              >
                <strong>{item.message}</strong>
                <small>{new Date(item.createdAt).toLocaleString()}</small>
              </button>
            ))}
            {!projectNotifications.length && <p>No project notifications yet.</p>}
          </section>
        )}
        <main className="ws-content">
          {data.project.status === 'Archived' && (
            <div className="ws-notice">
              This project is archived. The workspace is read-only; the owner can restore it in
              Settings.
            </div>
          )}
          {View ? (
            <View {...props} />
          ) : (
            <Empty title="Module not found">
              <Link to={base}>Open project overview</Link>
            </Empty>
          )}
        </main>
      </div>
    </div>
  );
}
export function ProjectInvitationPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <div className="container ws-invitation">
      <div className="card">
        <Users size={36} />
        <h1>Join the project team</h1>
        <p>
          Accept this invitation to enter the shared LinkUp workspace with the role selected by the
          project owner.
        </p>
        {error && (
          <p role="alert" className="ws-error">
            {error}
          </p>
        )}
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const response = await apiClient.post(`/projects/invitations/${token}/accept`);
              navigate(`/projects/${response.data.projectId}/workspace`);
            } catch (error) {
              setError(error.message);
              setBusy(false);
            }
          }}
        >
          {busy ? 'Joining…' : 'Accept invitation'}
        </button>
      </div>
    </div>
  );
}
