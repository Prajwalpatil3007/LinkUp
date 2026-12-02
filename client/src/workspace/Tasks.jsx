import { saveBlob } from './api';
import React, { useState } from 'react';
import { MessageSquare, Paperclip, Calendar, Trash2, CheckSquare } from 'lucide-react';
import {
  AddButton,
  PageTitle,
  Editor,
  Dialog,
  Confirm,
  Empty,
  dateLabel,
  overdue,
  MemberSelect,
} from './common';
const statuses = ['To Do', 'In Progress', 'Completed'];
const priorities = ['Low', 'Medium', 'High', 'Urgent'];
export default function Tasks({ data, api, act, user, manage, write }) {
  const [editor, setEditor] = useState(null),
    [detailId, setDetailId] = useState(null),
    [deleting, setDeleting] = useState(null);
  const [query, setQuery] = useState(''),
    [assignee, setAssignee] = useState(''),
    [priority, setPriority] = useState(''),
    [status, setStatus] = useState(''),
    [sort, setSort] = useState('deadline');
  const [comment, setComment] = useState(''),
    [check, setCheck] = useState('');
  const detail = data.tasks.find((task) => task._id === detailId);
  const name = (id) => data.members.find((member) => member._id === id)?.name || 'Unassigned';
  const tasks = data.tasks
    .filter(
      (task) =>
        (!query ||
          `${task.title} ${task.description || ''}`.toLowerCase().includes(query.toLowerCase())) &&
        (!assignee || task.assignee === assignee) &&
        (!priority || task.priority === priority) &&
        (!status || task.status === status),
    )
    .sort((a, b) =>
      sort === 'priority'
        ? priorities.indexOf(b.priority) - priorities.indexOf(a.priority)
        : (a.deadline || '9999').localeCompare(b.deadline || '9999'),
    );
  const allowed = (task) => write && (manage || task.assignee === user._id);
  const update = (task, body) => act(() => api.send('PATCH', `/tasks/${task._id}`, body));
  const fields = [
    { key: 'title', label: 'Task title', required: true },
    { key: 'description', label: 'Description', type: 'textarea' },
    {
      key: 'assignee',
      label: 'Assignee',
      options: data.members.map((member) => ({ value: member._id, label: member.name })),
    },
    {
      key: 'parentTask',
      label: 'Parent task (optional)',
      options: data.tasks
        .filter((task) => task._id !== editor?._id)
        .map((task) => ({ value: task._id, label: task.title })),
    },
    { key: 'priority', label: 'Priority', options: priorities, required: true },
    { key: 'startDate', label: 'Start date', type: 'date' },
    { key: 'deadline', label: 'Deadline', type: 'date' },
    { key: 'githubIssue', label: 'GitHub issue URL', type: 'url' },
    {
      key: 'dependencies',
      label: 'Depends on',
      type: 'multiselect',
      choices: data.tasks
        .filter((task) => task._id !== editor?._id)
        .map((task) => ({ value: task._id, label: task.title })),
      hint: 'Use Ctrl or Command to select multiple tasks.',
    },
  ];
  return (
    <>
      <PageTitle title="Tasks" description="A clear path from an idea to completed work.">
        {manage && (
          <AddButton onClick={() => setEditor({ priority: 'Medium' })}>New task</AddButton>
        )}
      </PageTitle>
      <div className="ws-filters">
        <input
          aria-label="Search tasks"
          placeholder="Search tasks…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <MemberSelect
          members={data.members}
          value={assignee}
          onChange={setAssignee}
          label="Filter by assignee"
        />
        <select
          aria-label="Filter priority"
          value={priority}
          onChange={(event) => setPriority(event.target.value)}
        >
          <option value="">All priorities</option>
          {priorities.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <select
          aria-label="Filter status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option value="">All statuses</option>
          {statuses.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <select
          aria-label="Sort tasks"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
        >
          <option value="deadline">Deadline first</option>
          <option value="priority">Priority first</option>
        </select>
      </div>
      <div className="ws-kanban">
        {statuses.map((column) => (
          <section
            key={column}
            className="ws-kanban-column"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              const task = data.tasks.find(
                (task) => task._id === event.dataTransfer.getData('text/plain'),
              );
              if (task && allowed(task)) update(task, { status: column });
            }}
          >
            <h3>
              <span
                className={`ws-column-dot ${column === 'Completed' ? 'done' : column === 'In Progress' ? 'active' : ''}`}
              />
              {column}
              <span className="ws-count">
                {tasks.filter((task) => task.status === column).length}
              </span>
            </h3>
            {tasks
              .filter((task) => task.status === column)
              .map((task) => (
                <article
                  className="ws-task"
                  key={task._id}
                  draggable={allowed(task)}
                  onDragStart={(event) => event.dataTransfer.setData('text/plain', task._id)}
                >
                  <div className="ws-between">
                    <span className={`ws-priority ${task.priority.toLowerCase()}`}>
                      {task.priority}
                    </span>
                    {overdue(task) && <span className="ws-overdue">Overdue</span>}
                  </div>
                  <button className="ws-task-title" onClick={() => setDetailId(task._id)}>
                    {task.title}
                  </button>
                  <p>{task.description?.slice(0, 100)}</p>
                  <div className="ws-task-meta">
                    <span>
                      <Calendar size={13} />
                      {dateLabel(task.deadline)}
                    </span>
                    <span>
                      <MessageSquare size={13} />
                      {task.comments?.length || 0}
                    </span>
                  </div>
                  <div className="ws-task-bottom">
                    <span>{name(task.assignee)}</span>
                    <span>
                      <CheckSquare size={13} />
                      {task.checklist?.filter((item) => item.done).length || 0}/
                      {task.checklist?.length || 0}
                    </span>
                  </div>
                </article>
              ))}
            {!tasks.some((task) => task.status === column) && (
              <p className="ws-column-empty">
                {column === 'To Do'
                  ? 'Ready for the next idea.'
                  : column === 'In Progress'
                    ? 'Work in motion appears here.'
                    : 'Finished work belongs here.'}
              </p>
            )}
          </section>
        ))}
      </div>
      {editor && (
        <Editor
          title={editor._id ? 'Edit task' : 'Create task'}
          fields={fields}
          initial={Object.fromEntries(
            fields.map((field) => [
              field.key,
              editor[field.key] ?? (field.key === 'dependencies' ? [] : ''),
            ]),
          )}
          onClose={() => setEditor(null)}
          onSave={(values) =>
            act(
              () =>
                api.send(
                  editor._id ? 'PATCH' : 'POST',
                  editor._id ? `/tasks/${editor._id}` : '/tasks',
                  {
                    ...values,
                    assignee: values.assignee || null,
                    parentTask: values.parentTask || null,
                  },
                ),
              true,
            )
          }
        />
      )}
      {detail && (
        <Dialog wide title={detail.title} onClose={() => setDetailId(null)}>
          <div className="ws-form">
            <div className="ws-between">
              <span className={`ws-priority ${detail.priority.toLowerCase()}`}>
                {detail.priority}
              </span>
              {manage && (
                <div className="ws-actions">
                  <button className="btn btn-ghost" onClick={() => setEditor(detail)}>
                    Edit task
                  </button>
                  <button
                    className="ws-icon"
                    aria-label="Delete task"
                    onClick={() => setDeleting(detail)}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              )}
            </div>
            <p className="ws-pre">{detail.description || 'No description yet.'}</p>
            <label>
              Status
              <select
                disabled={!allowed(detail)}
                value={detail.status}
                onChange={(event) => update(detail, { status: event.target.value })}
              >
                {statuses.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <p>
              {name(detail.assignee)} · Due {dateLabel(detail.deadline)}
            </p>
            {detail.githubIssue && (
              <a href={detail.githubIssue} target="_blank" rel="noreferrer">
                Linked GitHub issue
              </a>
            )}
            <h4>Subtasks</h4>
            {data.tasks
              .filter((task) => task.parentTask === detail._id)
              .map((task) => (
                <button key={task._id} className="ws-link" onClick={() => setDetailId(task._id)}>
                  {task.title} · {task.status}
                </button>
              ))}
            {manage && (
              <button
                className="ws-link"
                onClick={() => setEditor({ parentTask: detail._id, priority: 'Medium' })}
              >
                Add subtask
              </button>
            )}
            <h4>Checklist</h4>
            {detail.checklist?.map((item, index) => (
              <label className="ws-check" key={item._id || index}>
                <input
                  type="checkbox"
                  disabled={!allowed(detail)}
                  checked={item.done}
                  onChange={(event) =>
                    update(detail, {
                      checklist: detail.checklist.map((row, i) => ({
                        title: row.title,
                        done: i === index ? event.target.checked : row.done,
                      })),
                    })
                  }
                />
                {item.title}
              </label>
            ))}
            {manage && (
              <form
                className="ws-inline"
                onSubmit={(event) => {
                  event.preventDefault();
                  update(detail, {
                    checklist: [
                      ...(detail.checklist || []).map((item) => ({
                        title: item.title,
                        done: item.done,
                      })),
                      { title: check, done: false },
                    ],
                  });
                  setCheck('');
                }}
              >
                <input
                  required
                  aria-label="Checklist item"
                  placeholder="Add a checklist item"
                  value={check}
                  onChange={(event) => setCheck(event.target.value)}
                />
                <button className="btn btn-ghost">Add</button>
              </form>
            )}
            {!!detail.dependencies?.length && (
              <>
                <h4>Dependencies</h4>
                {detail.dependencies.map((id) => (
                  <p key={id}>
                    {data.tasks.find((task) => task._id === id)?.title || 'Deleted task'}
                  </p>
                ))}
              </>
            )}
            <h4>
              <Paperclip size={16} /> Attachments
            </h4>
            {detail.attachments?.map((id) => (
              <button
                className="ws-link"
                key={id}
                onClick={() => {
                  const file = data.files.find((file) => file._id === id);
                  if (file) act(async () => saveBlob(await api.download(file), file.name));
                }}
              >
                {data.files.find((file) => file._id === id)?.name || 'Deleted file'}
              </button>
            ))}
            {allowed(detail) && (
              <label>
                Upload attachment
                <input
                  type="file"
                  onChange={(event) => {
                    const file = event.target.files[0];
                    if (file)
                      act(async () => {
                        const uploaded = await api.upload(file, 'Source Code');
                        await api.send('PATCH', `/tasks/${detail._id}`, {
                          attachments: [...(detail.attachments || []), uploaded.item._id],
                        });
                      });
                  }}
                />
              </label>
            )}
            <h4>Comments</h4>
            {detail.comments?.map((item) => (
              <div key={item._id} className="ws-comment">
                <strong>{name(item.author)}</strong>
                <p>{item.text}</p>
                <small>{new Date(item.createdAt).toLocaleString()}</small>
              </div>
            ))}
            {write && (
              <form
                className="ws-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  act(async () => {
                    await api.send('POST', `/tasks/${detail._id}/comment`, { text: comment });
                    setComment('');
                  });
                }}
              >
                <label>
                  Comment · use @name to mention a teammate
                  <textarea
                    required
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                  />
                </label>
                <button className="btn btn-primary">Add comment</button>
              </form>
            )}
          </div>
        </Dialog>
      )}
      {deleting && (
        <Confirm
          title="Delete task?"
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            act(async () => {
              await api.send('DELETE', `/tasks/${deleting._id}`);
              setDetailId(null);
            }, true)
          }
        >
          This removes the task and its comments.
        </Confirm>
      )}
    </>
  );
}
