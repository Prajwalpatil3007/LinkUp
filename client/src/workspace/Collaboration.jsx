import React, { useState } from 'react';
import {
  Send,
  Pin,
  Reply,
  Paperclip,
  Pencil,
  Trash2,
  Search,
  Hash,
  CheckCircle2,
} from 'lucide-react';
import { PageTitle, AddButton, Editor, Empty, Dialog, Confirm, Avatar } from './common';
import { saveBlob } from './api';
const channels = ['general', 'development', 'design', 'research', 'announcements'];
export function TeamChat({ data, user, api, act, write, manage }) {
  const [channel, setChannel] = useState('general'),
    [recipient, setRecipient] = useState(''),
    [query, setQuery] = useState(''),
    [text, setText] = useState(''),
    [reply, setReply] = useState(null),
    [attachment, setAttachment] = useState(null),
    [editing, setEditing] = useState(null),
    [deleting, setDeleting] = useState(null);
  const person = (id) => data.members.find((member) => member._id === id);
  const messages = data.chat
    .filter((message) =>
      recipient
        ? message.recipient && [message.createdBy, message.recipient].includes(recipient)
        : !message.recipient && message.channel === channel,
    )
    .filter((message) => !query || message.text.toLowerCase().includes(query.toLowerCase()));
  const interact = (message, body) =>
    act(() => api.send('POST', `/chat/${message._id}/interact`, body));
  const submit = (event) => {
    event.preventDefault();
    act(async () => {
      const attachments = attachment ? [(await api.upload(attachment, '')).item._id] : [];
      await api.send('POST', '/chat', {
        text,
        channel,
        recipient: recipient || null,
        replyTo: reply?._id || null,
        attachments,
      });
      setText('');
      setAttachment(null);
      setReply(null);
    });
  };
  return (
    <>
      <PageTitle title="Team chat" description="Stay in sync, without losing the context." />
      <div className="ws-chat-layout">
        <aside className="ws-chat-channels">
          <h4>Channels</h4>
          {channels.map((value) => (
            <button
              className={!recipient && value === channel ? 'selected' : ''}
              key={value}
              onClick={() => {
                setChannel(value);
                setRecipient('');
                setReply(null);
              }}
            >
              <Hash size={16} />
              {value}
            </button>
          ))}
          <h4>Direct messages</h4>
          {data.members
            .filter((member) => member._id !== user._id)
            .map((member) => (
              <button
                key={member._id}
                className={recipient === member._id ? 'selected' : ''}
                onClick={() => {
                  setRecipient(member._id);
                  setReply(null);
                }}
              >
                <span
                  className={`ws-presence ${data.online.includes(member._id) ? 'online' : ''}`}
                />
                {member.name}
              </button>
            ))}
        </aside>
        <section className="ws-chat-room">
          <div className="ws-chat-header">
            <h3>{recipient ? person(recipient)?.name : `#${channel}`}</h3>
            <input
              aria-label="Search messages"
              placeholder="Search this conversation"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="ws-message-list">
            {!messages.length && (
              <Empty title="Start the conversation">
                Share an update, a question, or something the team should see.
              </Empty>
            )}
            {messages.map((message) => (
              <article key={message._id} className={`ws-message ${message.pinned ? 'pinned' : ''}`}>
                <Avatar member={person(message.createdBy)} />
                <div className="ws-message-body">
                  <div className="ws-between">
                    <strong>
                      {person(message.createdBy)?.name || 'Former member'}{' '}
                      <small>
                        {new Date(message.createdAt).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {message.editedAt ? ' · edited' : ''}
                      </small>
                    </strong>
                    {message.pinned && <Pin size={14} />}
                  </div>
                  {message.replyTo && (
                    <blockquote>
                      Replying to:{' '}
                      {data.chat
                        .find((item) => item._id === message.replyTo)
                        ?.text?.slice(0, 100) || 'Earlier message'}
                    </blockquote>
                  )}
                  <p className="ws-pre">{message.text}</p>
                  {message.attachments?.map((id) => {
                    const file = data.files.find((file) => file._id === id);
                    return (
                      file && (
                        <button
                          key={id}
                          className="ws-link"
                          onClick={() =>
                            act(async () => saveBlob(await api.download(file), file.name))
                          }
                        >
                          <Paperclip size={14} />
                          {file.name}
                        </button>
                      )
                    );
                  })}
                  <div className="ws-message-actions">
                    {write && (
                      <>
                        <button
                          title="Reply"
                          aria-label="Reply to message"
                          onClick={() => setReply(message)}
                        >
                          <Reply size={14} />
                        </button>
                        {['👍', '❤️', '🎉', '👀'].map((emoji) => (
                          <button
                            className={
                              message.reactions?.[emoji]?.includes(user._id) ? 'reacted' : ''
                            }
                            key={emoji}
                            aria-label={`React ${emoji}`}
                            onClick={() => interact(message, { action: 'react', emoji })}
                          >
                            {emoji} {message.reactions?.[emoji]?.length || ''}
                          </button>
                        ))}
                        {manage && (
                          <button
                            aria-label="Pin message"
                            onClick={() => interact(message, { action: 'pin' })}
                          >
                            <Pin size={14} />
                          </button>
                        )}
                        {(message.createdBy === user._id || manage) && (
                          <>
                            <button aria-label="Edit message" onClick={() => setEditing(message)}>
                              <Pencil size={14} />
                            </button>
                            <button
                              aria-label="Delete message"
                              onClick={() => setDeleting(message)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
          {write && (manage || recipient || channel !== 'announcements') && (
            <form className="ws-chat-composer" onSubmit={submit}>
              {reply && (
                <div className="ws-between">
                  <small>
                    Replying to {person(reply.createdBy)?.name}: {reply.text.slice(0, 80)}
                  </small>
                  <button type="button" className="ws-link" onClick={() => setReply(null)}>
                    Cancel reply
                  </button>
                </div>
              )}
              <label className="ws-sr" htmlFor="chat-message">
                Your message
              </label>
              <textarea
                id="chat-message"
                required={!attachment}
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={recipient ? 'Write a private message…' : `Message #${channel}…`}
              />
              <div className="ws-between">
                <div className="ws-actions">
                  <label className="ws-upload-link">
                    <Paperclip size={16} />
                    {attachment ? attachment.name : 'Attach file'}
                    <input type="file" onChange={(event) => setAttachment(event.target.files[0])} />
                  </label>
                  <select
                    aria-label="Mention teammate"
                    value=""
                    onChange={(event) => setText((value) => `${value}@${event.target.value} `)}
                  >
                    <option value="">@mention</option>
                    {data.members.map((member) => (
                      <option key={member._id}>{member.name}</option>
                    ))}
                  </select>
                </div>
                <button className="btn btn-primary">
                  <Send size={15} />
                  Send
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
      {editing && (
        <Editor
          title="Edit message"
          fields={[{ key: 'text', label: 'Message', type: 'textarea', required: true }]}
          initial={{ text: editing.text }}
          onClose={() => setEditing(null)}
          onSave={(values) => act(() => api.send('PATCH', `/chat/${editing._id}`, values), true)}
        />
      )}
      {deleting && (
        <Confirm
          title="Delete message?"
          onClose={() => setDeleting(null)}
          onConfirm={() => act(() => api.send('DELETE', `/chat/${deleting._id}`), true)}
        >
          This removes the message from the team conversation.
        </Confirm>
      )}
    </>
  );
}
export function Discussions({ data, user, api, act, write, manage }) {
  const [editor, setEditor] = useState(null),
    [selected, setSelected] = useState(null),
    [query, setQuery] = useState(''),
    [category, setCategory] = useState(''),
    [reply, setReply] = useState(''),
    [attachment, setAttachment] = useState(null),
    [deleting, setDeleting] = useState(null);
  const discussion = data.discussions.find((item) => item._id === selected);
  const name = (id) => data.members.find((member) => member._id === id)?.name || 'Former member';
  const fields = [
    { key: 'title', label: 'Topic title', required: true },
    { key: 'text', label: 'Discussion', type: 'textarea', required: true },
    { key: 'category', label: 'Category', required: true, options: channels },
  ];
  const list = data.discussions
    .filter(
      (item) =>
        (!query || `${item.title} ${item.text}`.toLowerCase().includes(query.toLowerCase())) &&
        (!category || item.category === category),
    )
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  const interact = (body) =>
    act(() => api.send('POST', `/discussions/${discussion._id}/interact`, body));
  return (
    <>
      <PageTitle
        title="Discussions"
        description="Give decisions and deeper questions a place to live."
      >
        {write && (
          <AddButton onClick={() => setEditor({ category: 'general' })}>New discussion</AddButton>
        )}
      </PageTitle>
      <div className="ws-filters">
        <input
          aria-label="Search discussions"
          placeholder="Search discussions…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label="Discussion category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          <option value="">All categories</option>
          {channels.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </div>
      <div className="ws-card">
        {list.length ? (
          list.map((item) => (
            <button
              className="ws-discussion-row"
              key={item._id}
              onClick={() => setSelected(item._id)}
            >
              <div>
                <span className="ws-kicker">
                  #{item.category} {item.pinned ? '· Pinned' : ''}
                </span>
                <h3>{item.title}</h3>
                <p>{item.text.slice(0, 140)}</p>
                <small>
                  {name(item.createdBy)} · {new Date(item.createdAt).toLocaleDateString()}
                </small>
              </div>
              <span>
                {item.acceptedReply && <CheckCircle2 size={18} />} {item.replies?.length || 0}{' '}
                replies
              </span>
            </button>
          ))
        ) : (
          <Empty title="Make room for a good question">
            Start a topic to collect ideas and agree on the next step.
          </Empty>
        )}
      </div>
      {editor && (
        <Editor
          title={editor._id ? 'Edit discussion' : 'New discussion'}
          fields={fields}
          initial={Object.fromEntries(fields.map((field) => [field.key, editor[field.key] || '']))}
          onClose={() => {
            setEditor(null);
            setAttachment(null);
          }}
          onSave={(values) =>
            act(async () => {
              const attachments = attachment
                ? [
                    ...(editor.attachments || []),
                    (await api.upload(attachment, 'Documentation')).item._id,
                  ]
                : editor.attachments || [];
              return api.send(
                editor._id ? 'PATCH' : 'POST',
                editor._id ? `/discussions/${editor._id}` : '/discussions',
                { ...values, attachments },
              );
            }, true)
          }
        >
          <label>
            Attach a document
            <input type="file" onChange={(event) => setAttachment(event.target.files[0])} />
          </label>
        </Editor>
      )}
      {discussion && (
        <Dialog wide title={discussion.title} onClose={() => setSelected(null)}>
          <div className="ws-form">
            <div className="ws-between">
              <span>
                #{discussion.category} · {name(discussion.createdBy)}
              </span>
              <div className="ws-actions">
                {manage && (
                  <button
                    className="ws-icon"
                    aria-label="Pin discussion"
                    onClick={() => interact({ action: 'pin' })}
                  >
                    <Pin size={16} />
                  </button>
                )}
                {write && (manage || discussion.createdBy === user._id) && (
                  <>
                    <button className="btn btn-ghost" onClick={() => setEditor(discussion)}>
                      Edit
                    </button>
                    <button
                      className="ws-icon"
                      aria-label="Delete discussion"
                      onClick={() => setDeleting(discussion)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </div>
            </div>
            <p className="ws-pre">{discussion.text}</p>
            {discussion.attachments?.map((id) => {
              const file = data.files.find((file) => file._id === id);
              return (
                file && (
                  <button
                    className="ws-link"
                    key={id}
                    onClick={() => act(async () => saveBlob(await api.download(file), file.name))}
                  >
                    {file.name}
                  </button>
                )
              );
            })}
            <h4>Replies</h4>
            {discussion.replies?.map((item) => (
              <article
                key={item._id}
                className={`ws-comment ${discussion.acceptedReply === item._id ? 'accepted' : ''}`}
              >
                <strong>
                  {name(item.author)}{' '}
                  {discussion.acceptedReply === item._id && '· Accepted solution'}
                </strong>
                <p className="ws-pre">{item.text}</p>
                {write && (
                  <div className="ws-actions">
                    <button
                      className="ws-link"
                      onClick={() => interact({ action: 'vote', replyId: item._id })}
                    >
                      Helpful ({item.votes?.length || 0})
                    </button>
                    {(manage || discussion.createdBy === user._id) && (
                      <button
                        className="ws-link"
                        onClick={() => interact({ action: 'accept', replyId: item._id })}
                      >
                        Accept solution
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
            {write && (
              <form
                className="ws-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  act(async () => {
                    await api.send('POST', `/discussions/${discussion._id}/comment`, {
                      text: reply,
                    });
                    setReply('');
                  });
                }}
              >
                <label>
                  Your reply
                  <textarea
                    required
                    value={reply}
                    onChange={(event) => setReply(event.target.value)}
                  />
                </label>
                <button className="btn btn-primary">Post reply</button>
              </form>
            )}
          </div>
        </Dialog>
      )}
      {deleting && (
        <Confirm
          title="Delete discussion?"
          onClose={() => setDeleting(null)}
          onConfirm={() =>
            act(async () => {
              await api.send('DELETE', `/discussions/${deleting._id}`);
              setSelected(null);
            }, true)
          }
        >
          This removes the discussion and all its replies.
        </Confirm>
      )}
    </>
  );
}
