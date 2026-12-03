import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  ArrowLeft, BarChart3, Bell, BookOpen, CalendarDays, Check, ChevronRight,
  CircleHelp, FileText, Flag, FolderKanban, FolderOpen, GraduationCap, Lightbulb, Lock,
  Menu, MessageCircle, MessageSquare, Pin, Plus, Search,
  Send, Settings, Shield, Sparkles, ThumbsUp, Users, X, Download, Upload,
  Trophy, Handshake, Eye
} from 'lucide-react';
import { communityAPI } from '../services/api';
import apiClient from '../services/api';
import { useAuth } from '../context/AuthContext';
import { firebaseAuth } from '../services/firebase';
import { useToast } from '../context/ToastContext';
import CategoryBadge from '../components/CategoryBadge';
import '../workspace/workspace.css';
import './CommunityWorkspacePage.css';

const sections = [
  ['overview', 'Overview', BarChart3], ['announcements', 'Announcements', Bell],
  ['discussions', 'Discussions', MessageSquare], ['chat', 'Community chat', MessageCircle],
  ['events', 'Events & activities', CalendarDays], ['projects', 'Community projects', FolderKanban],
  ['ideas', 'Ideas & polls', Lightbulb], ['learning', 'Learning hub', GraduationCap],
  ['resources', 'Resources & documents', FileText], ['members', 'Members', Users],
  ['mentorship', 'Mentorship', Handshake], ['leaderboard', 'Leaderboard', Trophy],
  ['analytics', 'Analytics', BarChart3], ['moderation', 'Moderation', Shield],
  ['settings', 'Community settings', Settings]
];
const typeFor = { announcements: 'announcement', discussions: 'discussion', events: 'event', projects: 'project', ideas: null, learning: null, resources: 'resource', mentorship: 'mentorship', moderation: 'report', chat: 'chat' };
const iconStyle = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 };
const timeLabel = value => value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
const personName = value => value?.name || 'Community member';

export default function CommunityWorkspacePage() {
  const { id, module = 'overview' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { addToast } = useToast();
  const [community, setCommunity] = useState(null);
  const [overview, setOverview] = useState(null);
  const [items, setItems] = useState([]);
  const [posts, setPosts] = useState([]);
  const [members, setMembers] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isMember, setIsMember] = useState(false);
  const [isInvited, setIsInvited] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [search, setSearch] = useState('');
  const [resourceFolder, setResourceFolder] = useState('');
  const [showComposer, setShowComposer] = useState(false);
  const [sending, setSending] = useState(false);
  const [composer, setComposer] = useState({ title: '', content: '', startsAt: '', endsAt: '', location: '', category: 'general', options: '' });
  const [chatText, setChatText] = useState('');
  const [chatChannel, setChatChannel] = useState('general');
  const [chatLive, setChatLive] = useState(false);
  const [typingNames, setTypingNames] = useState([]);
  const [chatSocket, setChatSocket] = useState(null);
  const [assistantPrompt, setAssistantPrompt] = useState('');
  const [assistantAnswer, setAssistantAnswer] = useState('');
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [settingsForm, setSettingsForm] = useState({ name: '', description: '', isPrivate: false, rules: '' });
  const section = sections.find(entry => entry[0] === module) || sections[0];
  const currentUserId = String(user?._id || user?.id || '');
  const currentMember = useMemo(() => members.find(member => String(member.user?._id || member.user?.id || member.user || '') === currentUserId), [members, currentUserId]);
  const isCommunityOwner = String(community?.creator?._id || community?.creator?.id || community?.creator || '') === currentUserId;
  const canModerate = ['Admin', 'Moderator'].includes(currentMember?.role) || isCommunityOwner || user?.roles?.includes('Administrator');
  const isAdmin = currentMember?.role === 'Admin' || isCommunityOwner || user?.roles?.includes('Administrator');
  const base = `/communities/${id}`;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const communityResult = await communityAPI.getById(id);
      const c = communityResult.data.community;
      setCommunity(c);
      const identity = String(user?._id || user?.id || '');
      const currentMembership = (communityResult.data.members || []).find(member => String(member.user?._id || member.user?.id || member.user || '') === identity && (!member.status || member.status === 'active'));
      const creatorId = String(c.creator?._id || c.creator?.id || c.creator || '');
      const hasWorkspaceAccess = !!communityResult.data.isMember || !!currentMembership || creatorId === identity || user?.roles?.includes('Administrator');
      setIsMember(hasWorkspaceAccess);
      setIsInvited(!!communityResult.data.isInvited);
      setSettingsForm({ name: c.name, description: c.description, isPrivate: !!c.isPrivate, rules: (c.rules || []).join('\n') });
      if (!hasWorkspaceAccess) {
        setMembers(communityResult.data.members || []);
        setLoading(false);
        return;
      }
      const over = await communityAPI.overview(id);
      setOverview(over.data);
      setMembers(over.data.members || []);
      if (module === 'overview' || module === 'discussions') {
        const postResult = await communityAPI.getPosts(id);
        setPosts(postResult.data.posts || []);
      }
      if (module === 'discussions') {
        const result = await communityAPI.getItems(id, { type: 'discussion', search });
        setItems(result.data.items || []);
      } else if (module === 'members') {
        const result = await communityAPI.members(id, { search });
        setMembers(result.data.members || []);
      } else if (module === 'leaderboard') {
        setLeaderboard((await communityAPI.leaderboard(id)).data.leaderboard || []);
      } else if (module === 'analytics') {
        setAnalytics((await communityAPI.analytics(id)).data.analytics || null);
      } else if (typeFor[module]) {
        const result = await communityAPI.getItems(id, { type: typeFor[module], search, ...(module === 'chat' ? { channel: chatChannel } : {}), ...(module === 'resources' ? { folder: resourceFolder } : {}) });
        setItems(result.data.items || []);
      } else if (module === 'ideas' || module === 'learning') {
        const types = module === 'ideas' ? ['idea', 'poll', 'challenge'] : ['course', 'learningPath'];
        const results = await Promise.all(types.map(type => communityAPI.getItems(id, { type, search })));
        setItems(results.flatMap(result => result.data.items || []).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
      }
    } catch (error) {
      if (error.response?.status === 403) setIsMember(false);
      else addToast(error.message || 'Could not load this community workspace.', 'error');
    } finally { setLoading(false); }
  }, [id, module, search, chatChannel, resourceFolder, addToast, user]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { setMobileMenu(false); }, [module]);
  useEffect(() => {
    if (!isMember || module !== 'chat') return undefined;
    let socket;
    let cancelled = false;
    const connect = async () => {
      try {
      const apiUrl = new URL(apiClient.defaults.baseURL, window.location.origin);
      const token = await firebaseAuth?.currentUser?.getIdToken();
      if (cancelled || !token) return;
      socket = io(import.meta.env.VITE_REALTIME_URL || apiUrl.origin, { path: '/api/workspace-socket', auth: { token }, transports: ['polling'] });
      if (!socket || typeof socket.on !== 'function') throw new Error('Realtime chat is unavailable.');
      socket.on('connect', () => socket.emit('community:join', id, result => setChatLive(!!result?.success)));
      socket.on('community:message', message => {
        if (message.channel === chatChannel) setItems(current => current.some(item => item._id === message._id) ? current : [...current, message]);
      });
      socket.on('community:typing', event => {
        if (event.channel !== chatChannel) return;
        setTypingNames(current => [...new Set([...current, event.name])]);
        window.setTimeout(() => setTypingNames(current => current.filter(name => name !== event.name)), 2500);
      });
      socket.on('disconnect', () => setChatLive(false));
      socket.on('connect_error', () => setChatLive(false));
      setChatSocket(socket);
      } catch (error) {
        setChatLive(false);
        addToast(error.message || 'Community chat is temporarily unavailable.', 'error');
      }
    };
    connect();
    return () => { cancelled = true; socket?.disconnect(); setChatSocket(null); setChatLive(false); };
  }, [id, isMember, module, chatChannel, addToast]);

  const postComposer = async event => {
    event.preventDefault();
    setSending(true);
    try {
      const data = { category: composer.category };
      if (module === 'events') Object.assign(data, { startsAt: composer.startsAt, endsAt: composer.endsAt, location: composer.location, rsvps: [], feedback: [] });
      if (module === 'ideas' && composer.options.trim()) data.options = composer.options.split('\n').map(option => option.trim()).filter(Boolean).map(label => ({ label, votes: [] }));
      const type = module === 'announcements' ? 'announcement' : module === 'events' ? 'event' : module === 'projects' ? 'project' : module === 'mentorship' ? 'mentorship' : module === 'learning' ? (composer.category === 'path' ? 'learningPath' : 'course') : module === 'ideas' ? (composer.category === 'poll' ? 'poll' : composer.category === 'challenge' ? 'challenge' : 'idea') : 'discussion';
      await communityAPI.createItem(id, { type, title: composer.title, content: composer.content, category: composer.category, data });
      setComposer({ title: '', content: '', startsAt: '', endsAt: '', location: '', category: 'general', options: '' });
      setShowComposer(false);
      addToast('Published to the community workspace.', 'success');
      await refresh();
    } catch (error) { addToast(error.message || 'Could not publish this item.', 'error'); }
    finally { setSending(false); }
  };

  const onJoin = async () => {
    try {
      const result = await communityAPI.join(id);
      addToast(result.data.message, 'success');
      await refresh();
    } catch (error) { addToast(error.message, 'error'); }
  };

  const createLegacyPost = async event => {
    event.preventDefault(); setSending(true);
    try {
      await communityAPI.createPost(id, { title: composer.title, content: composer.content, tags: [] });
      setComposer({ ...composer, title: '', content: '' }); setShowComposer(false); await refresh();
      addToast('Discussion posted.', 'success');
    } catch (error) { addToast(error.message, 'error'); } finally { setSending(false); }
  };

  const handleReaction = async item => {
    try { await communityAPI.react(id, item._id); await refresh(); }
    catch (error) { addToast(error.message, 'error'); }
  };
  const handleComment = async (item, content) => {
    if (!content.trim()) return;
    try { await communityAPI.comment(id, item._id, { content }); await refresh(); }
    catch (error) { addToast(error.message, 'error'); }
  };
  const handleUpdate = async (item, data) => {
    try { await communityAPI.updateItem(id, item._id, data); await refresh(); }
    catch (error) { addToast(error.message, 'error'); }
  };
  const handleEventFeedback = async (item, data) => {
    try { await communityAPI.eventFeedback(id, item._id, data); addToast('Event feedback saved.', 'success'); await refresh(); }
    catch (error) { addToast(error.message, 'error'); }
  };
  const handleVote = async (item, optionIndex) => {
    try { await communityAPI.votePoll(id, item._id, optionIndex); await refresh(); }
    catch (error) { addToast(error.message, 'error'); }
  };
  const handleProgress = async item => {
    try { await communityAPI.updateProgress(id, item._id); await refresh(); }
    catch (error) { addToast(error.message, 'error'); }
  };
  const handleBookmark = async item => {
    try { await communityAPI.bookmark(id, item._id); await refresh(); }
    catch (error) { addToast(error.message, 'error'); }
  };
  const handleDelete = async item => {
    if (!window.confirm(`Delete “${item.title}”?`)) return;
    try { await communityAPI.deleteItem(id, item._id); await refresh(); addToast('Community item deleted.', 'success'); }
    catch (error) { addToast(error.message || 'Could not delete this item.', 'error'); }
  };
  const handleReport = async item => {
    const reason = window.prompt('Why are you reporting this content?');
    if (!reason?.trim()) return;
    const targetId = item._id;
    try { await communityAPI.createItem(id, { type: 'report', title: `Report: ${item.title || 'community post'}`, content: '', data: { targetId, reason: reason.trim() } }); addToast('Report sent to community moderators.', 'success'); }
    catch (error) { addToast(error.message || 'Report could not be sent.', 'error'); }
  };
  const handleLegacyComment = async (post, content) => {
    if (!content.trim()) return;
    try { await communityAPI.addComment(post._id, { content }); await refresh(); }
    catch (error) { addToast(error.message, 'error'); }
  };
  const uploadResource = async event => {
    const file = event.target.files?.[0]; if (!file) return;
    const body = new FormData(); body.append('file', file); body.append('title', file.name); body.append('folder', resourceFolder);
    try { await communityAPI.uploadResource(id, body); addToast('Resource uploaded securely.', 'success'); await refresh(); }
    catch (error) { addToast(error.message || 'Upload failed.', 'error'); }
    finally { event.target.value = ''; }
  };
  const createFolder = async () => {
    const title = window.prompt('Folder name');
    if (!title?.trim()) return;
    if (title.trim().length > 80 || /[\\/]/.test(title)) return addToast('Folder names must be 1–80 characters and cannot contain slashes.', 'error');
    try { await communityAPI.createItem(id, { type: 'resource', title: title.trim(), content: '', data: { isFolder: true, folder: resourceFolder } }); await refresh(); }
    catch (error) { addToast(error.message || 'Folder could not be created.', 'error'); }
  };
  const downloadResource = async item => {
    try {
      const response = await communityAPI.downloadResource(id, item._id);
      const url = URL.createObjectURL(response.data); const anchor = document.createElement('a'); anchor.href = url; anchor.download = item.data?.filename || item.title; anchor.click(); URL.revokeObjectURL(url);
    } catch (error) { addToast(error.message || 'Could not download resource.', 'error'); }
  };
  const previewResource = async item => {
    const preview = window.open('about:blank', '_blank');
    try {
      const response = await communityAPI.downloadResource(id, item._id, true);
      const url = URL.createObjectURL(response.data);
      if (preview) preview.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) { preview?.close(); addToast(error.message || 'Preview unavailable for this file.', 'error'); }
  };
  const sendChat = event => {
    event.preventDefault(); if (!chatText.trim() || !chatSocket) return;
    chatSocket.emit('community:send', { communityId: id, text: chatText, channel: chatChannel }, result => {
      if (result?.success) setChatText(''); else addToast(result?.message || 'Message could not be sent.', 'error');
    });
  };
  const askAssistant = async event => {
    event.preventDefault(); if (!assistantPrompt.trim()) return;
    setAssistantLoading(true); setAssistantAnswer('');
    try { const result = await communityAPI.askAssistant(id, assistantPrompt); setAssistantAnswer(result.data.answer); }
    catch (error) { setAssistantAnswer(error.message || 'The assistant could not answer right now.'); }
    finally { setAssistantLoading(false); }
  };
  const saveSettings = async event => {
    event.preventDefault();
    try { const result = await communityAPI.updateSettings(id, { ...settingsForm, rules: settingsForm.rules.split('\n').map(rule => rule.trim()).filter(Boolean) }); setCommunity(result.data.community); addToast('Community settings saved.', 'success'); }
    catch (error) { addToast(error.message, 'error'); }
  };

  if (loading && !community) return <div className="container" style={{ padding: 70, textAlign: 'center' }}>Loading community workspace…</div>;
  if (!community) return <div className="container" style={{ padding: 70, textAlign: 'center' }}><h2>Community not found</h2><Link to="/communities" className="btn btn-primary">Back to Communities</Link></div>;

  return <div className="main-content cw-page">
    <div className="cw-topline"><Link to="/communities"><ArrowLeft size={16} /> Communities</Link><span> / </span><strong>{community.name}</strong><button className="cw-mobile-toggle" onClick={() => setMobileMenu(value => !value)} aria-label="Toggle community navigation">{mobileMenu ? <X size={18} /> : <Menu size={18} />}</button></div>
    <div className="cw-layout">
      <aside className={`cw-sidebar ${mobileMenu ? 'is-open' : ''}`}>
        <div className="cw-brand"><div className="cw-avatar">{community.name.slice(0, 1).toUpperCase()}</div><div><strong>{community.name}</strong><small>{community.membersCount || members.length} members</small></div></div>
        <nav aria-label="Community workspace">
          {sections.map(([key, label, Icon]) => <button key={key} className={`cw-nav ${module === key ? 'active' : ''}`} onClick={() => navigate(`${base}/${key}`)}><Icon size={17} /><span>{label}</span>{module === key && <ChevronRight size={14} />}</button>)}
        </nav>
        <div className="cw-sidebar-bottom"><CategoryBadge category={community.category} size="sm"/><span className="cw-live"><i/> LinkUp workspace</span></div>
      </aside>
      <main className="cw-main">
        <header className="cw-header">
          <div><div className="cw-eyebrow">{community.isPrivate ? <><Lock size={13}/> Private community</> : 'COMMUNITY WORKSPACE'}</div><h1>{section[1]}</h1><p>{community.name} <span>·</span> {community.description}</p></div>
          {isMember && ['announcements','discussions','events','projects','ideas','learning','mentorship'].includes(module) && <button className="btn btn-primary" onClick={() => setShowComposer(true)}><Plus size={16}/> {module === 'events' ? 'Create event' : module === 'announcements' ? 'New announcement' : module === 'projects' ? 'Propose project' : module === 'ideas' ? 'Share idea or poll' : module === 'learning' ? 'Publish learning' : module === 'mentorship' ? 'Offer mentorship' : 'Start discussion'}</button>}
        </header>
        {!isMember ? <div className="cw-join card"><div className="cw-join-icon"><Users/></div><div><h2>{isInvited ? `You’re invited to ${community.name}` : community.isPrivate ? 'Request to join this community' : 'Join the conversation'}</h2><p>{isInvited ? 'Accept your invitation to open the community workspace.' : community.isPrivate ? 'A moderator will review your request before you can access discussions, events, and resources.' : 'Join to access discussions, events, learning resources, and collaboration tools.'}</p></div><button className="btn btn-primary" onClick={onJoin}>{isInvited ? 'Accept invitation' : community.isPrivate ? 'Request to join' : 'Join community'}</button></div> : <>
          {module !== 'overview' && module !== 'settings' && module !== 'analytics' && <div className="cw-toolbar"><label><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder={`Search ${section[1].toLowerCase()}…`} /></label>{module === 'resources' && <>{resourceFolder && <button className="btn btn-outline cw-folder-up" onClick={() => setResourceFolder(resourceFolder.split('/').slice(0, -1).join('/'))}><FolderOpen size={14}/>{resourceFolder.split('/').at(-1)} / ..</button>}<button className="btn btn-outline cw-folder-new" onClick={createFolder}><Plus size={14}/> New folder</button><label className="btn btn-outline cw-upload"><Upload size={15}/> Upload file<input type="file" onChange={uploadResource} accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip,.png,.jpg,.jpeg,.gif,.webp,.txt,.md,.csv,.json" /></label></>}{module === 'chat' && <select value={chatChannel} onChange={event => setChatChannel(event.target.value)}><option value="general"># general</option><option value="help"># help</option><option value="projects"># projects</option><option value="events"># events</option></select>}</div>}
          {loading ? <div className="cw-loading">Loading workspace data…</div> : <>
            {module === 'overview' && <OverviewPanel community={community} overview={overview} posts={posts} navigate={navigate} base={base} />}
            {module === 'discussions' && <DiscussionPanel posts={posts} items={items} user={user} isManager={canModerate} onLegacyLike={async post => { try { await communityAPI.likePost(post._id); await refresh(); } catch (error) { addToast(error.message, 'error'); } }} onLegacyComment={handleLegacyComment} onComment={handleComment} onReact={handleReaction} onBookmark={handleBookmark} onReport={handleReport} onUpdate={handleUpdate} />}
            {module === 'chat' && <ChatPanel items={items} text={chatText} setText={setChatText} channel={chatChannel} setChannel={setChatChannel} send={sendChat} live={chatLive} typingNames={typingNames} onReact={handleReaction} typing={() => chatSocket?.emit('community:typing', { communityId: id, channel: chatChannel })} />}
            {['announcements','events','projects','ideas','learning','resources','mentorship','moderation'].includes(module) && <ItemPanel module={module} items={items} user={user} members={members} isManager={canModerate} onReact={handleReaction} onComment={handleComment} onVote={handleVote} onReport={handleReport} onProgress={handleProgress} onDelete={handleDelete} onRsvp={async (item, status = 'going', userId) => { try { await communityAPI.rsvp(id, item._id, status, userId); await refresh(); } catch (error) { addToast(error.message, 'error'); } }} onFeedback={handleEventFeedback} onDownload={downloadResource} onPreview={previewResource} onOpenFolder={item => setResourceFolder([resourceFolder, item.title].filter(Boolean).join('/'))} onLinkProject={async item => { try { const result = await communityAPI.linkProject(id, item._id); navigate(result.data.url || `/projects/${result.data.projectId}/workspace`); } catch (error) { addToast(error.message, 'error'); } }} onUpdate={handleUpdate} />}
            {module === 'members' && <MembersPanel members={members} user={user} isAdmin={isAdmin} isManager={canModerate} onRole={async (member, role) => { try { await communityAPI.setMemberRole(id, member._id, role); await refresh(); } catch (error) { addToast(error.message, 'error'); } }} onRequest={async (member, action) => { try { await communityAPI.reviewRequest(id, member._id, action); await refresh(); } catch (error) { addToast(error.message, 'error'); } }} onInvite={async email => { try { await communityAPI.invite(id, email); addToast('Invitation sent.', 'success'); await refresh(); } catch (error) { addToast(error.message, 'error'); } }} />}
            {module === 'leaderboard' && <LeaderboardPanel leaderboard={leaderboard} />}
            {module === 'analytics' && <AnalyticsPanel analytics={analytics} />}
            {module === 'settings' && <SettingsPanel community={community} form={settingsForm} setForm={setSettingsForm} save={saveSettings} isAdmin={isAdmin} />}
            {module === 'learning' && <AssistantPanel prompt={assistantPrompt} setPrompt={setAssistantPrompt} answer={assistantAnswer} ask={askAssistant} loading={assistantLoading} />}
          </>}
        </>}
      </main>
    </div>
    {showComposer && <Composer module={module} composer={composer} setComposer={setComposer} close={() => setShowComposer(false)} submit={module === 'discussions' ? createLegacyPost : postComposer} sending={sending} />}
  </div>;
}

function OverviewPanel({ community, overview, posts, navigate, base }) {
  const stats = overview?.stats || {};
  return <div className="cw-overview">
    <div className="cw-stats">{[['Members', stats.members, Users], ['Active this month', stats.activeMembers, Eye], ['Discussions', stats.discussions, MessageSquare], ['Events attendance', stats.eventAttendance, CalendarDays]].map(([label, value, Icon]) => <div className="card cw-stat" key={label}><Icon size={18}/><strong>{value || 0}</strong><span>{label}</span></div>)}</div>
    <div className="cw-overview-grid"><section className="card cw-panel"><div className="cw-panel-heading"><h2>Community activity</h2><button onClick={() => navigate(`${base}/discussions`)}>View discussions <ChevronRight size={14}/></button></div>
      {(posts || []).slice(0, 4).map(post => <article className="cw-activity" key={post._id}><div className="cw-activity-icon"><MessageSquare size={16}/></div><div><strong>{post.title}</strong><p>{post.content}</p><small>{personName(post.author)} · {timeLabel(post.createdAt)}</small></div></article>)}
      {(overview?.recentActivity || []).slice(0, 4).map(item => <article className="cw-activity" key={item._id}><div className="cw-activity-icon"><Sparkles size={16}/></div><div><strong>{item.title}</strong><p>{item.content}</p><small>{personName(item.createdBy)} · {item.type} · {timeLabel(item.createdAt)}</small></div></article>)}
      {!posts?.length && !overview?.recentActivity?.length && <EmptyState text="Start a discussion to bring the community together."/>}
    </section><div className="cw-overview-side"><section className="card cw-panel"><div className="cw-panel-heading"><h2>Upcoming events</h2><button onClick={() => navigate(`${base}/events`)}>All events</button></div>{(overview?.upcomingEvents || []).map(item => <div className="cw-event-mini" key={item._id}><div><strong>{item.title}</strong><small>{timeLabel(item.data?.startsAt)}</small></div><CalendarDays size={18}/></div>)}{!overview?.upcomingEvents?.length && <EmptyState text="No upcoming events yet."/>}</section><section className="card cw-panel"><h2>Community admins</h2><div className="cw-admin-list">{(overview?.admins || []).slice(0, 5).map(member => <span key={member._id}><img src={member.user?.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(personName(member.user))}&background=176B87&color=ffffff`} alt=""/>{personName(member.user)} <small>{member.role}</small></span>)}</div></section></div></div>
    <section className="card cw-about"><div><h2>About {community.name}</h2><p>{community.description}</p></div><div className="cw-rules"><strong>Community guidelines</strong>{(community.rules || []).slice(0, 4).map((rule, index) => <span key={index}><Check size={14}/>{rule}</span>)}</div></section>
  </div>;
}

function DiscussionPanel({ posts = [], items = [], user, isManager, onLegacyLike, onLegacyComment, onComment, onReact, onBookmark, onReport, onUpdate }) {
  return <div className="cw-feed">{posts.map(post => <article className="card cw-post" key={`post-${post._id}`}><div className="cw-post-meta"><div className="cw-person"><Avatar person={post.author}/><span><strong>{personName(post.author)}</strong><small>{timeLabel(post.createdAt)}</small></span></div>{post.isAnnouncement && <span className="cw-pill"><Pin size={12}/> Announcement</span>}</div><h2>{post.title}</h2><p className="cw-content">{post.content}</p><div className="cw-post-actions"><button onClick={() => onLegacyLike(post)}><ThumbsUp size={15}/> {post.likes?.length || 0}</button><span><MessageSquare size={15}/> {post.comments?.length || 0}</span>{!isManager && <button onClick={() => onReport(post)}><Flag size={14}/> Report</button>}</div><Comments item={post} onComment={onLegacyComment} legacy/></article>)}{items.map(item => <ItemCard key={item._id} item={item} user={user} isManager={isManager} onReact={onReact} onComment={onComment} onBookmark={onBookmark} onReport={onReport} onUpdate={onUpdate}/>)}{!posts.length && !items.length && <EmptyState text="No discussions yet. Start the first conversation."/>}</div>;
}

function ChatPanel({ items, text, setText, channel, setChannel, send, live, typing, typingNames, onReact }) {
  const endRef = React.useRef(null);
  useEffect(() => { if (typeof endRef.current?.scrollIntoView === 'function') endRef.current.scrollIntoView({ behavior: 'smooth' }); }, [items]);
  return <section className="card cw-chat"><header><div><strong>#{channel}</strong><small>{live ? 'Live connection' : 'Reconnecting…'} · {items.length} messages</small></div><span className={live ? 'cw-live' : 'cw-live offline'}><i/>{live ? 'LIVE' : 'OFFLINE'}</span></header><div className="cw-chat-log">{items.map(item => <div className="cw-chat-line" key={item._id}><Avatar person={item.createdBy}/><div><strong>{personName(item.createdBy)} <small>{timeLabel(item.createdAt)}</small></strong><p>{item.content}</p><button className="cw-chat-reaction" onClick={() => onReact(item)}>👍 {item.reactions?.length || ''}</button></div></div>)}{typingNames?.length > 0 && <small className="cw-typing">{typingNames.join(', ')} typing…</small>}{!items.length && <EmptyState text="Say hello and start the community chat."/>}<div ref={endRef}/></div><form onSubmit={send}><input value={text} onChange={event => { setText(event.target.value); typing(); }} maxLength={4000} placeholder="Message the community… Use @name to mention someone"/><button className="btn btn-primary" disabled={!live || !text.trim()}><Send size={16}/> Send</button></form></section>;
}

function ItemPanel({ module, items, user, members, isManager, onReact, onComment, onReport, onVote, onProgress, onDelete, onRsvp, onFeedback, onDownload, onPreview, onOpenFolder, onLinkProject, onUpdate }) {
  return <div className="cw-feed">{items.map(item => <ItemCard key={item._id} item={item} user={user} members={members} module={module} isManager={isManager} onReact={onReact} onComment={onComment} onReport={onReport} onVote={onVote} onProgress={onProgress} onDelete={onDelete} onRsvp={onRsvp} onFeedback={onFeedback} onDownload={onDownload} onPreview={onPreview} onOpenFolder={onOpenFolder} onLinkProject={onLinkProject} onUpdate={onUpdate}/>)}{!items.length && <EmptyState text={emptyMessage[module] || 'Nothing here yet.'}/>}</div>;
}
const emptyMessage = { announcements: 'No announcements have been posted.', events: 'No events scheduled. Add a workshop, webinar, meetup, or competition.', projects: 'No project proposals yet. Find collaborators and make an idea real.', ideas: 'No ideas or polls yet. Share a suggestion with the community.', learning: 'No learning content has been published yet.', resources: 'No files yet. Upload shared documents and learning materials.', mentorship: 'No mentors or guidance requests yet.', moderation: 'No reports are awaiting review.' };

function ItemCard({ item, user, members = [], module, isManager, onReact, onComment, onBookmark, onReport, onVote, onProgress, onDelete, onRsvp, onFeedback, onDownload, onPreview, onOpenFolder, onLinkProject, onUpdate }) {
  const [comment, setComment] = useState('');
  const [feedback, setFeedback] = useState('');
  const isResource = item.type === 'resource';
  const rsvps = item.data?.rsvps || [];
  const mine = rsvps.find(rsvp => String(rsvp.user?._id || rsvp.user) === String(user?._id));
  const options = item.data?.options || [];
  return <article className="card cw-post"><div className="cw-post-meta"><div className="cw-person"><Avatar person={item.createdBy}/><span><strong>{personName(item.createdBy)}</strong><small>{timeLabel(item.createdAt)} · {item.category || item.type}</small></span></div><span className="cw-pill">{item.pinned && <Pin size={12}/>} {item.type}</span></div><h2>{item.title}</h2>{item.content && <p className="cw-content">{item.content}</p>}
    {item.type === 'event' && <><div className="cw-event-details"><span><CalendarDays size={15}/>{timeLabel(item.data?.startsAt)}</span><span><Users size={15}/>{rsvps.length} registered</span>{item.data?.location && <span>{item.data.location}</span>}<button className="btn btn-outline btn-sm" onClick={() => onRsvp(item)}>{mine ? 'RSVP confirmed' : 'RSVP'}</button></div>{isManager && rsvps.filter(rsvp => rsvp.status !== 'attended').map(rsvp => { const attendee = members.find(member => String(member.user?._id || member.user) === String(rsvp.user?._id || rsvp.user)); return <div className="cw-attendee" key={String(rsvp.user?._id || rsvp.user)}><span>{personName(attendee?.user)} · {rsvp.status}</span><button className="btn btn-outline btn-sm" onClick={() => onRsvp(item, 'attended', String(rsvp.user?._id || rsvp.user))}>Mark attended</button></div>; })}{Date.parse(item.data?.startsAt) < Date.now() && mine && <form className="cw-event-feedback" onSubmit={event => { event.preventDefault(); onFeedback(item, { rating: Number(event.currentTarget.elements.rating.value), content: feedback }); setFeedback(''); }}><select name="rating" aria-label="Event rating" defaultValue="5"><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option></select><input value={feedback} onChange={event => setFeedback(event.target.value)} placeholder="Share event feedback" maxLength={2000}/><button className="btn btn-outline btn-sm">Send feedback</button></form>}</>}
    {item.type === 'poll' && options.map((option, index) => <div className="cw-poll-option" key={index}><span>{option.label}</span><button onClick={() => onVote(item, index)}>{option.votes?.length || 0} vote{option.votes?.length === 1 ? '' : 's'}</button></div>)}
    {item.type === 'resource' && (item.data?.isFolder ? <div className="cw-resource"><button className="cw-folder-card" onClick={() => onOpenFolder(item)}><FolderOpen size={21}/><span><strong>{item.title}</strong><small>Folder</small></span><ChevronRight size={16}/></button>{(isManager || String(item.createdBy?._id || item.createdBy) === String(user?._id)) && <button className="btn btn-outline btn-sm" onClick={() => onDelete(item)}>Delete</button>}</div> : <div className="cw-resource"><FileText size={21}/><span><strong>{item.data?.filename || item.title}</strong><small>{item.data?.mime || 'Shared file'} · {Math.ceil((item.data?.size || 0) / 1024)} KB{item.data?.folder ? ` · ${item.data.folder}` : ''}</small></span>{['application/pdf','image/png','image/jpeg','image/gif','image/webp'].includes(item.data?.mime) && <button className="btn btn-outline btn-sm" onClick={() => onPreview(item)}><Eye size={14}/> Preview</button>}<button className="btn btn-outline btn-sm" onClick={() => onDownload(item)}><Download size={14}/> Download</button>{(isManager || String(item.createdBy?._id || item.createdBy) === String(user?._id)) && <button className="btn btn-outline btn-sm" onClick={() => onDelete(item)}>Delete</button>}</div>)}
    {item.type === 'project' && <div className="cw-project-link"><span>{item.data?.projectId ? 'Connected to the LinkUp Projects workspace.' : 'Community proposal · recruit collaborators and plan together.'}</span><button className="btn btn-outline btn-sm" onClick={() => onLinkProject(item)}>{item.data?.projectId ? 'Open project workspace' : 'Create project workspace'}</button></div>}
    {item.type === 'course' || item.type === 'learningPath' ? <button className="btn btn-outline btn-sm cw-course-action" onClick={() => onProgress(item)}>{item.data?.progress?.includes(String(user?._id)) ? <><Check size={14}/> Completed · update progress</> : <><BookOpen size={14}/> Mark learning complete</>}</button> : null}
    {item.type === 'report' && isManager && <div className="cw-report-controls"><span>Reason: {item.data?.reason} · target {item.data?.targetId}</span><button className="btn btn-outline btn-sm" onClick={() => onUpdate(item, { data: { status: 'resolved' }, hidden: true })}>Resolve report</button></div>}
    {item.type === 'discussion' && <div className="cw-post-actions"><button onClick={() => onReact(item)}><ThumbsUp size={15}/> {item.reactions?.length || 0}</button><button onClick={() => onBookmark?.(item)}><Pin size={15}/>{item.bookmarks?.map(value => String(value?._id || value)).includes(String(user?._id)) ? 'Saved' : 'Save'}</button>{(String(item.createdBy?._id || item.createdBy) === String(user?._id) || isManager) && <button onClick={() => onUpdate(item, { acceptedAnswer: item.acceptedAnswer ? '' : String(user?._id) })}><Check size={15}/> {item.acceptedAnswer ? 'Answer accepted' : 'Accept answer'}</button>}{isManager && <button onClick={() => onUpdate(item, { pinned: !item.pinned })}><Pin size={15}/>{item.pinned ? 'Unpin' : 'Pin'}</button>}</div>}
    {['idea','challenge','mentorship','announcement'].includes(item.type) && <div className="cw-post-actions"><button onClick={() => onReact(item)}><ThumbsUp size={15}/> {item.reactions?.length || 0}</button><span><MessageSquare size={15}/> {item.comments?.length || 0}</span>{!isManager && <button onClick={() => onReport(item)}><Flag size={14}/> Report</button>}{isManager && <button onClick={() => onUpdate(item, { pinned: !item.pinned })}><Pin size={14}/>{item.pinned ? 'Unpin' : 'Pin'}</button>}</div>}
    {item.type !== 'chat' && item.type !== 'report' && <Comments item={item} onComment={onComment}/>}
    {module === 'moderation' && isManager && <button className="btn btn-outline btn-sm" onClick={() => onUpdate(item, { hidden: true, data: { status: 'resolved' } })}>Resolve</button>}
  </article>;
}

function Comments({ item, onComment, legacy = false }) {
  const [value, setValue] = useState('');
  const comments = item.comments || [];
  return <div className="cw-comments">{comments.slice(-3).map((comment, index) => <p key={comment._id || index}><strong>{personName(comment.author)}:</strong> {comment.content}</p>)}<form onSubmit={event => { event.preventDefault(); onComment(item, value); setValue(''); }}><input value={value} onChange={event => setValue(event.target.value)} placeholder="Add a comment…" maxLength={4000}/><button disabled={!value.trim()} aria-label="Send comment"><Send size={14}/></button></form></div>;
}

function MembersPanel({ members, user, isAdmin, isManager, onRole, onRequest, onInvite }) {
  const [query, setQuery] = useState('');
  const [email, setEmail] = useState('');
  const filtered = members.filter(member => `${member.user?.name || ''} ${(member.user?.skills || []).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  return <section className="card cw-members">{isManager && <form className="cw-invite-form" onSubmit={event => { event.preventDefault(); if (email.trim()) onInvite(email.trim()).then(() => setEmail('')); }}><input type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="Invite an existing LinkUp member by email" required/><button className="btn btn-outline btn-sm"><Plus size={14}/> Invite member</button></form>}<label className="cw-member-search"><Search size={15}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search members and skills"/></label>{filtered.map(member => <div className="cw-member-row" key={member._id}><Avatar person={member.user}/><div className="cw-member-info"><strong>{personName(member.user)}</strong><small>{member.user?.roles?.[0] || 'LinkUp member'} · {member.user?.skills?.slice(0, 3).join(', ') || member.role}</small></div>{member.status === 'pending' ? <><span className="cw-pill">Join request</span>{isManager && <div className="cw-member-actions"><button className="btn btn-primary btn-sm" onClick={() => onRequest(member, 'accept')}>Approve</button><button className="btn btn-outline btn-sm" onClick={() => onRequest(member, 'reject')}>Decline</button></div>}</> : member.status === 'invited' ? <span className="cw-pill">Invitation sent</span> : <><Link className="cw-message-link" to={`/messages?user=${member.user?._id || member.user}`}>Message</Link>{isAdmin ? <select aria-label={`Role for ${personName(member.user)}`} value={member.role} disabled={String(member.user?._id) === String(user?._id)} onChange={event => onRole(member, event.target.value)}><option>Member</option><option>Moderator</option><option>Admin</option></select> : <span className="cw-pill">{member.role}</span>}</>}</div>)}{!filtered.length && <EmptyState text="No members match your search."/>}</section>;
}

function LeaderboardPanel({ leaderboard }) { return <section className="card cw-leaderboard"><p>Points reflect community contributions and received reactions. Badges are earned from recorded participation.</p>{leaderboard.map((entry, index) => <div className="cw-rank" key={entry.user?._id}><strong className="cw-rank-number">{index < 3 ? ['🥇','🥈','🥉'][index] : index + 1}</strong><Avatar person={entry.user}/><span><strong>{personName(entry.user)}</strong><small>{entry.role} {entry.points >= 100 ? '· Community Champion' : entry.points >= 30 ? '· Contributor' : entry.points >= 10 ? '· Active Member' : ''}</small></span><b>{entry.points} pts</b></div>)}{!leaderboard.length && <EmptyState text="Member activity will appear here."/>}</section>; }

function AnalyticsPanel({ analytics }) { if (!analytics) return <EmptyState text="Analytics are available to community moderators."/>; const rows = [['Total members', analytics.totalMembers], ['Active members, 30 days', analytics.activeMembers30d], ['New registrations, 30 days', analytics.newMembers30d], ['Discussions', analytics.discussions], ['Engagement actions', analytics.engagement], ['Event RSVPs', analytics.eventRsvps], ['Resources', analytics.resources]]; return <div className="cw-analytics">{rows.map(([label, value]) => <div className="card cw-analytics-tile" key={label}><span>{label}</span><strong>{value || 0}</strong></div>)}<section className="card cw-panel cw-breakdown"><h2>Activity by workspace area</h2>{Object.entries(analytics.contentByType || {}).map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</section></div>; }

function SettingsPanel({ community, form, setForm, save, isAdmin }) { return <form className="card cw-settings" onSubmit={save}><h2>Community profile</h2><p>Update the details members see when they discover this community.</p><label>Community name<input disabled={!isAdmin} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}/></label><label>Description<textarea disabled={!isAdmin} rows={4} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })}/></label><label>Community guidelines <small>One guideline per line</small><textarea disabled={!isAdmin} rows={5} value={form.rules} onChange={event => setForm({ ...form, rules: event.target.value })}/></label><label className="cw-privacy"><input disabled={!isAdmin} type="checkbox" checked={form.isPrivate} onChange={event => setForm({ ...form, isPrivate: event.target.checked })}/><span><strong>Private community</strong><small>Members need moderator approval before they can view workspace content.</small></span>{form.isPrivate ? <Lock size={18}/> : <Eye size={18}/>}</label>{isAdmin && <button className="btn btn-primary">Save settings</button>}{!isAdmin && <p>Only community admins can change workspace settings.</p>}</form>; }

function AssistantPanel({ prompt, setPrompt, answer, ask, loading }) { return <section className="card cw-assistant"><div className="cw-assistant-mark"><Sparkles size={21}/></div><div><h2>Ask the community assistant</h2><p>Answers use this community’s discussions, announcements, courses, events, and resources that you are allowed to access.</p></div><form onSubmit={ask}><textarea rows={3} value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="Ask a question about community resources or recent discussions…"/><button className="btn btn-primary" disabled={loading || !prompt.trim()}>{loading ? 'Thinking…' : 'Ask assistant'}</button></form>{answer && <div className="cw-answer"><strong>Community assistant</strong><p>{answer}</p></div>}</section>; }

function Composer({ module, composer, setComposer, close, submit, sending }) {
  const needsDates = module === 'events';
  const isIdea = module === 'ideas';
  const isLearning = module === 'learning';
  const title = module === 'announcements' ? 'Publish an announcement' : module === 'events' ? 'Create community event' : module === 'projects' ? 'Propose a community project' : module === 'ideas' ? 'Share an idea or poll' : module === 'learning' ? 'Publish learning material' : module === 'mentorship' ? 'Offer mentorship or request guidance' : 'Start a discussion';
  return <div className="cw-modal-backdrop" onMouseDown={event => event.target === event.currentTarget && close()}><form className="cw-modal card" onSubmit={submit}><header><h2>{title}</h2><button type="button" onClick={close} aria-label="Close"><X size={18}/></button></header><label>Title<input required maxLength={240} value={composer.title} onChange={event => setComposer({ ...composer, title: event.target.value })} placeholder="Give this a clear title"/></label><label>{module === 'mentorship' ? 'Details and skills' : 'Description'}<textarea rows={4} value={composer.content} onChange={event => setComposer({ ...composer, content: event.target.value })} placeholder="Add the details members need…"/></label>
    {needsDates && <div className="cw-form-grid"><label>Starts at<input required type="datetime-local" value={composer.startsAt} onChange={event => setComposer({ ...composer, startsAt: event.target.value })}/></label><label>Ends at<input type="datetime-local" value={composer.endsAt} onChange={event => setComposer({ ...composer, endsAt: event.target.value })}/></label><label>Location or meeting link<input value={composer.location} onChange={event => setComposer({ ...composer, location: event.target.value })} placeholder="Online or venue"/></label></div>}
    {isIdea && <><label>Post type<select value={composer.category} onChange={event => setComposer({ ...composer, category: event.target.value })}><option value="general">Idea</option><option value="poll">Poll</option><option value="challenge">Weekly challenge</option></select></label>{composer.category === 'poll' && <label>Poll options<textarea rows={3} value={composer.options} onChange={event => setComposer({ ...composer, options: event.target.value })} placeholder="One option per line"/></label>}</>}
    {isLearning && <label>Material type<select value={composer.category} onChange={event => setComposer({ ...composer, category: event.target.value })}><option value="course">Course</option><option value="path">Learning path</option></select></label>}
    <footer><button type="button" className="btn btn-outline" onClick={close}>Cancel</button><button className="btn btn-primary" disabled={sending}>{sending ? 'Publishing…' : 'Publish'}</button></footer></form></div>;
}

function Avatar({ person }) { return <img className="cw-avatar-small" src={person?.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(personName(person))}&background=176B87&color=ffffff`} alt=""/>; }
function EmptyState({ text }) { return <div className="cw-empty"><CircleHelp size={22}/><p>{text}</p></div>; }
