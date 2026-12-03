import React, { useEffect, useState } from 'react';
import {
  Folder,
  FileText,
  Upload,
  Download,
  Eye,
  MoreHorizontal,
  Trash2,
  CalendarDays,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import { PageTitle, AddButton, Editor, Empty, Dialog, Confirm, dateLabel, overdue } from './common';
import { saveBlob } from './api';
const initialFolders = [
  'Project Proposal',
  'Research',
  'Design',
  'Source Code',
  'Datasets',
  'Documentation',
  'Final Presentation',
];
export function Files({ data, user, api, act, write, manage }) {
  const [folder, setFolder] = useState(''),
    [query, setQuery] = useState(''),
    [sort, setSort] = useState('name'),
    [editor, setEditor] = useState(null),
    [deleting, setDeleting] = useState(null),
    [preview, setPreview] = useState(null),
    [uploads, setUploads] = useState([]);
  useEffect(
    () => () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );
  const name = (id) => data.members.find((member) => member._id === id)?.name || 'Former member';
  const list = data.files
    .filter((file) =>
      query
        ? `${file.name} ${file.description || ''} ${(file.tags || []).join(' ')}`
            .toLowerCase()
            .includes(query.toLowerCase())
        : file.folder === folder,
    )
    .sort(
      (a, b) =>
        Number(b.isFolder) - Number(a.isFolder) ||
        (sort === 'date'
          ? b.updatedAt.localeCompare(a.updatedAt)
          : sort === 'type'
            ? (a.name.split('.').pop() || '').localeCompare(b.name.split('.').pop() || '')
            : a.name.localeCompare(b.name)),
    );
  const upload = (file, fileId = '') => {
    if (!file) return;
    const id = `${Date.now()}-${Math.random()}`;
    setUploads((items) => [...items, { id, name: file.name, progress: 0 }]);
    void act(() =>
      api.upload(file, folder, fileId, (progress) =>
        setUploads((items) => items.map((item) => (item.id === id ? { ...item, progress } : item))),
      ),
    )
      .then((result) => {
        if (result?.success)
          setUploads((items) => items.map((item) => (item.id === id ? { ...item, progress: 100 } : item)));
      })
      .finally(() => setTimeout(() => setUploads((items) => items.filter((item) => item.id !== id)), 1800));
  };
  const showPreview = (file) =>
    act(async () => {
      const mime = file.versions.at(-1)?.mime;
      if (mime?.startsWith('text/')) {
        const blob = await api.download(file);
        setPreview({ name: file.name, text: (await blob.text()).slice(0, 200000) });
      } else if (mime?.startsWith('image/') || mime === 'application/pdf') {
        const url = await api.signedUrl(file, undefined, 'inline');
        if (url) setPreview({ name: file.name, url, mime });
        else {
          const blob = await api.download(file);
          setPreview({ name: file.name, url: URL.createObjectURL(blob), mime });
        }
      } else setPreview({ name: file.name, unsupported: true });
    });
  const download = async (file, version) => {
    const url = await api.signedUrl(file, version, 'attachment');
    if (url) {
      const link = document.createElement('a');
      link.href = url;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } else saveBlob(await api.download(file, version), file.name);
  };
  const metadataFields = [
    { key: 'name', label: editor?.isFolder ? 'Folder name' : 'File name', required: true },
    {
      key: 'folder',
      label: 'Parent folder',
      hint: 'Use / for subfolders. Leave blank for the project root.',
    },
    { key: 'description', label: 'Description', type: 'textarea' },
    { key: 'tags', label: 'Tags', hint: 'Separate tags with commas.' },
  ];
  return (
    <>
      <PageTitle
        title="Files & documents"
        description="Keep the source, research, and final handoff together."
      >
        {write && (
          <>
            <AddButton onClick={() => setEditor({ isFolder: true, folder })}>New folder</AddButton>
            <label className="btn btn-primary ws-upload-link">
              <Upload size={16} />
              Upload file
              <input
                type="file"
                multiple
                onChange={(event) => {
                  Array.from(event.target.files || []).forEach((file) => upload(file));
                  event.target.value = '';
                }}
              />
            </label>
          </>
        )}
      </PageTitle>
      {data.integrations.storage !== 'cloud' && (
        <div className="ws-notice">
          {data.integrations.storage === 'unconfigured'
            ? 'Supabase Storage needs configuration before uploads can be accepted.'
            : 'Development storage is active. Configure a private Supabase Storage bucket before deploying to production.'}{' '}
          Maximum file size: 20 MB.
        </div>
      )}
      {!!uploads.length && (
        <div className="ws-upload-progress" aria-live="polite">
          {uploads.map((item) => (
            <div className="ws-upload-progress-item" key={item.id}>
              <span>{item.name}</span>
              <progress max="100" value={item.progress} aria-label={`Uploading ${item.name}`} />
              <small>{item.progress}%</small>
            </div>
          ))}
        </div>
      )}
      <div className="ws-filters">
        <input
          aria-label="Search files"
          placeholder="Search files, descriptions or tags…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label="Sort files"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
        >
          <option value="name">Name</option>
          <option value="date">Latest first</option>
          <option value="type">File type</option>
        </select>
      </div>
      <div className="ws-folder-path">
        <button
          onClick={() => {
            setFolder('');
            setQuery('');
          }}
        >
          Project
        </button>
        {folder
          .split('/')
          .filter(Boolean)
          .map((part, index, parts) => (
            <React.Fragment key={index}>
              <span>/</span>
              <button onClick={() => setFolder(parts.slice(0, index + 1).join('/'))}>{part}</button>
            </React.Fragment>
          ))}
      </div>
      {!folder && !query && (
        <div className="ws-folder-shortcuts">
          {initialFolders
            .filter(
              (name) =>
                !data.files.some((file) => file.isFolder && file.name === name && !file.folder),
            )
            .map((name) => (
              <button key={name} onClick={() => setFolder(name)}>
                <Folder size={19} />
                {name}
              </button>
            ))}
        </div>
      )}
      <div className="ws-card ws-table-wrap">
        <table className="ws-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Uploaded by</th>
              <th>Updated</th>
              <th>Versions</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {list.map((file) => (
              <tr key={file._id}>
                <td>
                  <button
                    className="ws-file-name"
                    onClick={() =>
                      file.isFolder
                        ? setFolder(`${file.folder ? file.folder + '/' : ''}${file.name}`)
                        : showPreview(file)
                    }
                  >
                    {file.isFolder ? <Folder size={20} /> : <FileText size={20} />}
                    <span>
                      {file.name}
                      <small>{file.description || (file.tags || []).join(' · ')}</small>
                    </span>
                  </button>
                </td>
                <td>{name(file.createdBy)}</td>
                <td>{dateLabel(file.updatedAt)}</td>
                <td>
                  {!file.isFolder && (
                    <select
                      aria-label={`Download version of ${file.name}`}
                      defaultValue=""
                      onChange={(event) => {
                        const version = Number(event.target.value);
                        act(() => download(file, version));
                        event.target.value = '';
                      }}
                    >
                      <option value="" disabled>
                        {file.versions.length} versions
                      </option>
                      {file.versions.map((version, index) => (
                        <option key={version._id || index} value={index}>
                          v{index + 1} · {dateLabel(version.uploadedAt)}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td>
                  <div className="ws-actions">
                    {!file.isFolder && (
                      <>
                        <button
                          className="ws-icon"
                          aria-label={`Preview ${file.name}`}
                          onClick={() => showPreview(file)}
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          className="ws-icon"
                          aria-label={`Download ${file.name}`}
                          onClick={() =>
                            act(() => download(file))
                          }
                        >
                          <Download size={16} />
                        </button>
                      </>
                    )}
                    {write && (manage || file.createdBy === user._id) && (
                      <>
                        <button
                          className="ws-icon"
                          aria-label={`Edit ${file.name}`}
                          onClick={() => setEditor({ ...file, tags: (file.tags || []).join(', ') })}
                        >
                          <MoreHorizontal size={17} />
                        </button>
                        {!file.isFolder && (
                          <label title="Upload a new version" className="ws-upload-link">
                            <Upload size={16} />
                            <span className="ws-sr">New version of {file.name}</span>
                            <input
                              type="file"
                              onChange={(event) => {
                                upload(event.target.files[0], file._id);
                                event.target.value = '';
                              }}
                            />
                          </label>
                        )}
                        <button
                          className="ws-icon"
                          aria-label={`Delete ${file.name}`}
                          onClick={() => setDeleting(file)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && (
          <Empty title="A place for your project files">
            Upload a document or create a folder to get started.
          </Empty>
        )}
      </div>
      {editor && (
        <Editor
          title={editor._id ? 'Edit file details' : 'Create folder'}
          fields={metadataFields}
          initial={Object.fromEntries(
            metadataFields.map((field) => [field.key, editor[field.key] || '']),
          )}
          onClose={() => setEditor(null)}
          onSave={(values) =>
            act(
              () =>
                api.send(
                  editor._id ? 'PATCH' : 'POST',
                  editor._id ? `/files/${editor._id}` : '/files',
                  {
                    ...values,
                    tags: values.tags
                      .split(',')
                      .map((value) => value.trim())
                      .filter(Boolean),
                    ...(!editor._id ? { isFolder: true } : {}),
                  },
                ),
              true,
            )
          }
        />
      )}
      {preview && (
        <Dialog wide title={preview.name} onClose={() => setPreview(null)}>
          <div className="ws-preview">
            {preview.text !== undefined ? (
              <pre>{preview.text}</pre>
            ) : preview.unsupported ? (
              <Empty title="Open this file in its native app">
                Download this document to view DOCX, PowerPoint, Excel, ZIP and source formats that
                your browser cannot preview.
              </Empty>
            ) : preview.mime?.startsWith('image/') ? (
              <img src={preview.url} alt={preview.name} />
            ) : (
              <iframe title={preview.name} src={preview.url} />
            )}
          </div>
        </Dialog>
      )}
      {deleting && (
        <Confirm
          title={`Delete ${deleting.name}?`}
          onClose={() => setDeleting(null)}
          onConfirm={() => act(() => api.send('DELETE', `/files/${deleting._id}`), true)}
        >
          File deletion removes every stored version. A folder must be empty before it can be
          deleted.
        </Confirm>
      )}
    </>
  );
}
export function Timeline({ data, api, act, manage }) {
  const [editor, setEditor] = useState(null),
    [view, setView] = useState('timeline'),
    [deleting, setDeleting] = useState(null);
  const allDates = [...data.tasks, ...data.milestones]
    .flatMap((item) => [item.startDate, item.deadline])
    .filter(Boolean)
    .map(Date.parse)
    .filter(Number.isFinite);
  const start = allDates.length ? Math.min(...allDates) : Date.now(),
    end = Math.max(start + 86400000, ...allDates);
  const fields = [
    { key: 'title', label: 'Milestone title', required: true },
    { key: 'description', label: 'Description', type: 'textarea' },
    {
      key: 'owner',
      label: 'Milestone owner',
      options: data.members.map((member) => ({ value: member._id, label: member.name })),
    },
    { key: 'startDate', label: 'Start date', type: 'date' },
    { key: 'deadline', label: 'Deadline', type: 'date', required: true },
  ];
  const rows = [
    ...data.milestones.map((item) => ({ ...item, kind: 'milestone' })),
    ...data.tasks.map((item) => ({ ...item, kind: 'task' })),
  ].sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
  return (
    <>
      <PageTitle
        title="Timeline & milestones"
        description="Make the next deadline visible, and keep the bigger picture in view."
      >
        {manage && <AddButton onClick={() => setEditor({})}>New milestone</AddButton>}
      </PageTitle>
      <div className="ws-between">
        <div className="ws-tabs">
          <button
            className={view === 'timeline' ? 'selected' : ''}
            onClick={() => setView('timeline')}
          >
            Timeline
          </button>
          <button
            className={view === 'calendar' ? 'selected' : ''}
            onClick={() => setView('calendar')}
          >
            Calendar
          </button>
        </div>
        <span>
          {dateLabel(new Date(start).toISOString())} — {dateLabel(new Date(end).toISOString())}
        </span>
      </div>
      <>{view === 'calendar' && <ProjectCalendar items={rows} />}</>
      <div className="ws-card ws-gantt">
        {!rows.length ? (
          <Empty title="Map out the journey">
            Add a milestone or a task with a deadline to begin.
          </Empty>
        ) : (
          rows.map((item) => (
            <div key={item._id} className="ws-gantt-row">
              <div>
                <span className="ws-kicker">{item.kind}</span>
                <h4>{item.title}</h4>
                <small className={overdue(item) ? 'ws-overdue' : ''}>
                  {dateLabel(item.deadline)}
                  {overdue(item) ? ' · Overdue' : ''}
                </small>
                {item.kind === 'milestone' && manage && (
                  <div className="ws-actions">
                    <button className="ws-link" onClick={() => setEditor(item)}>
                      Edit
                    </button>
                    <button
                      className="ws-link"
                      onClick={() =>
                        act(() =>
                          api.send('PATCH', `/milestones/${item._id}`, {
                            completed: !item.completed,
                          }),
                        )
                      }
                    >
                      {item.completed ? 'Reopen' : 'Complete'}
                    </button>
                    <button className="ws-link" onClick={() => setDeleting(item)}>
                      Delete
                    </button>
                  </div>
                )}
              </div>
              {view === 'timeline' ? (
                <div
                  className="ws-gantt-track"
                  aria-label={`${item.title}: ${dateLabel(item.startDate)} to ${dateLabel(item.deadline)}`}
                >
                  <div
                    className={`ws-gantt-bar ${item.kind} ${item.completed || item.status === 'Completed' ? 'done' : ''}`}
                    style={{
                      left: `${Math.max(0, (((Date.parse(item.startDate || item.deadline) || start) - start) / (end - start)) * 100)}%`,
                      width: `${Math.max(3, Math.min(100, (((Date.parse(item.deadline) || end) - (Date.parse(item.startDate || item.deadline) || start)) / (end - start)) * 100))}%`,
                    }}
                  />
                </div>
              ) : (
                <span>
                  <CalendarDays size={16} />{' '}
                  {item.description?.slice(0, 150) ||
                    item.status ||
                    (item.completed ? 'Completed' : 'Upcoming')}
                </span>
              )}
            </div>
          ))
        )}
      </div>
      {editor && (
        <Editor
          title={editor._id ? 'Edit milestone' : 'Create milestone'}
          fields={fields}
          initial={Object.fromEntries(fields.map((field) => [field.key, editor[field.key] || '']))}
          onClose={() => setEditor(null)}
          onSave={(values) =>
            act(
              () =>
                api.send(
                  editor._id ? 'PATCH' : 'POST',
                  editor._id ? `/milestones/${editor._id}` : '/milestones',
                  { ...values, owner: values.owner || null },
                ),
              true,
            )
          }
        />
      )}
      {deleting && (
        <Confirm
          title="Delete milestone?"
          onClose={() => setDeleting(null)}
          onConfirm={() => act(() => api.send('DELETE', `/milestones/${deleting._id}`), true)}
        >
          This removes the milestone from the project timeline.
        </Confirm>
      )}
    </>
  );
}
export function Meetings({ data, api, act, manage }) {
  const [editor, setEditor] = useState(null),
    [deleting, setDeleting] = useState(null),
    [history, setHistory] = useState(false);
  const localDate = (value) =>
    value
      ? new Date(Date.parse(value) - new Date(value).getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16)
      : '';
  const fields = [
    { key: 'title', label: 'Meeting title', required: true },
    { key: 'description', label: 'Description', type: 'textarea' },
    {
      key: 'startsAt',
      label: 'Starts at (your local time)',
      type: 'datetime-local',
      required: true,
    },
    { key: 'endsAt', label: 'Ends at (your local time)', type: 'datetime-local', required: true },
    { key: 'url', label: 'Google Meet or external meeting link', type: 'url' },
    {
      key: 'participants',
      label: 'Invite team members',
      type: 'multiselect',
      choices: data.members.map((member) => ({ value: member._id, label: member.name })),
    },
    { key: 'agenda', label: 'Agenda', type: 'textarea' },
    { key: 'minutes', label: 'Meeting minutes', type: 'textarea' },
    { key: 'decisions', label: 'Decisions', type: 'textarea' },
    { key: 'actionItems', label: 'Action items', type: 'textarea' },
  ];
  const list = data.meetings
    .filter((item) =>
      history ? Date.parse(item.endsAt) < Date.now() : Date.parse(item.endsAt) >= Date.now(),
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return (
    <>
      <PageTitle
        title="Meetings"
        description="Get together with an agenda. Leave with a next step."
      >
        {manage && (
          <AddButton
            onClick={() => setEditor({ participants: data.members.map((member) => member._id) })}
          >
            Schedule meeting
          </AddButton>
        )}
      </PageTitle>
      <div className="ws-tabs">
        <button className={!history ? 'selected' : ''} onClick={() => setHistory(false)}>
          Upcoming
        </button>
        <button className={history ? 'selected' : ''} onClick={() => setHistory(true)}>
          Meeting history
        </button>
      </div>
      <div className="ws-grid-2">
        {list.map((item) => (
          <article key={item._id} className="ws-card ws-meeting">
            <div className="ws-between">
              <span className="ws-kicker">
                <CalendarDays size={15} /> {new Date(item.startsAt).toLocaleString()}
              </span>
              <span>
                {Math.round((Date.parse(item.endsAt) - Date.parse(item.startsAt)) / 60000)} min
              </span>
            </div>
            <h3>{item.title}</h3>
            <p>{item.description}</p>
            <div className="ws-tags">
              {item.participants.map((id) => (
                <span key={id}>
                  {data.members.find((member) => member._id === id)?.name || 'Former member'}
                </span>
              ))}
            </div>
            {[
              ['Agenda', item.agenda],
              ['Minutes', item.minutes],
              ['Decisions', item.decisions],
              ['Action items', item.actionItems],
            ]
              .filter(([, value]) => value)
              .map(([title, value]) => (
                <details key={title}>
                  <summary>{title}</summary>
                  <p className="ws-pre">{value}</p>
                </details>
              ))}
            <div className="ws-actions">
              {item.url && (
                <a className="btn btn-primary" href={item.url} target="_blank" rel="noreferrer">
                  Open meeting
                </a>
              )}
              {manage && (
                <>
                  <button className="btn btn-ghost" onClick={() => setEditor(item)}>
                    Edit meeting
                  </button>
                  <button
                    className="ws-icon"
                    aria-label="Delete meeting"
                    onClick={() => setDeleting(item)}
                  >
                    <Trash2 size={16} />
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
      {!list.length && (
        <div className="ws-card">
          <Empty title={history ? 'No past meetings' : 'No meetings on the calendar'}>
            {history
              ? 'Meeting notes will stay here after the meeting ends.'
              : 'Schedule time to plan, review, or unblock the team.'}
          </Empty>
        </div>
      )}
      {editor && (
        <Editor
          title={editor._id ? 'Edit meeting' : 'Schedule meeting'}
          fields={fields}
          initial={Object.fromEntries(
            fields.map((field) => [
              field.key,
              field.key === 'participants'
                ? editor.participants || []
                : ['startsAt', 'endsAt'].includes(field.key)
                  ? localDate(editor[field.key])
                  : editor[field.key] || '',
            ]),
          )}
          onClose={() => setEditor(null)}
          onSave={(values) =>
            act(
              () =>
                api.send(
                  editor._id ? 'PATCH' : 'POST',
                  editor._id ? `/meetings/${editor._id}` : '/meetings',
                  {
                    ...values,
                    startsAt: new Date(values.startsAt).toISOString(),
                    endsAt: new Date(values.endsAt).toISOString(),
                  },
                ),
              true,
            )
          }
        />
      )}
      {deleting && (
        <Confirm
          title="Delete meeting?"
          onClose={() => setDeleting(null)}
          onConfirm={() => act(() => api.send('DELETE', `/meetings/${deleting._id}`), true)}
        >
          This removes the meeting and its notes.
        </Confirm>
      )}
    </>
  );
}

function ProjectCalendar({ items }) {
  const [month, setMonth] = useState(() => new Date());
  const year = month.getFullYear(),
    index = month.getMonth();
  const first = new Date(year, index, 1).getDay(),
    days = new Date(year, index + 1, 0).getDate();
  return (
    <section className="ws-card">
      <div className="ws-between">
        <button className="btn btn-ghost" onClick={() => setMonth(new Date(year, index - 1, 1))}>
          Previous
        </button>
        <h3>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
        <button className="btn btn-ghost" onClick={() => setMonth(new Date(year, index + 1, 1))}>
          Next
        </button>
      </div>
      <div className="ws-calendar">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
          <strong key={day}>{day}</strong>
        ))}
        {Array.from({ length: first }, (_, i) => (
          <div key={'blank' + i} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const date = `${year}-${String(index + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
          return (
            <div key={date} className="ws-calendar-day">
              <time>{i + 1}</time>
              {items
                .filter((item) => item.deadline?.slice(0, 10) === date)
                .map((item) => (
                  <span className={item.kind} key={item._id} title={item.title}>
                    {item.title}
                  </span>
                ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}
