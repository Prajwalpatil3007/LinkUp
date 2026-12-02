import React, { useEffect, useRef, useState } from 'react';
import { X, Plus, Inbox } from 'lucide-react';
export const isoDate = (value) => (value ? value.slice(0, 10) : '');
export const dateLabel = (value) =>
  value
    ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value+'T00:00:00' : value).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Not set';
export const overdue = (item) =>
  item.deadline &&
  Date.parse(item.deadline) < Date.now() &&
  item.status !== 'Completed' &&
  !item.completed;
export function Avatar({ member }) {
  return (
    <span className="ws-avatar" title={member?.name}>
      {(member?.name || '?')
        .split(' ')
        .map((part) => part[0])
        .slice(0, 2)
        .join('')}
    </span>
  );
}
export function Empty({ title = 'Nothing here yet', children }) {
  return (
    <div className="ws-empty">
      <Inbox size={30} />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function PageTitle({ title, description, children }) {
  return (
    <header className="ws-page-title">
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <div className="ws-actions">{children}</div>
    </header>
  );
}
export function AddButton({ children, onClick }) {
  return (
    <button className="btn btn-primary" onClick={onClick}>
      <Plus size={16} />
      {children}
    </button>
  );
}
export function Dialog({ title, children, onClose, wide = false }) {
  const ref = useRef();
  useEffect(() => {
    const prior = document.activeElement;
    ref.current?.showModal();
    return () => prior?.focus?.();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`ws-dialog ${wide ? 'ws-dialog-wide' : ''}`}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="ws-dialog-title">
        <h3>{title}</h3>
        <button className="ws-icon" onClick={onClose} aria-label="Close dialog">
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Editor({
  title,
  fields,
  initial = {},
  onSave,
  onClose,
  saveLabel = 'Save changes',
  children,
}) {
  const [values] = useState(() =>
    Object.fromEntries(
      fields.map((field) => [
        field.key,
        initial[field.key] ?? (field.type === 'multiselect' ? [] : ''),
      ]),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const submitted = Object.fromEntries(
        fields.map((field) => {
          const input = event.currentTarget.elements.namedItem(field.key);
          return [
            field.key,
            field.type === 'multiselect'
              ? Array.from(input.selectedOptions, (option) => option.value)
              : input.value,
          ];
        }),
      );
      await onSave(submitted);
      onClose();
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="ws-form" onSubmit={submit}>
        {fields.map((field) => (
          <label key={field.key}>
            {field.label}
            {field.required ? ' *' : ''}
            {field.options ? (
              <select
                name={field.key}
                required={field.required}
                defaultValue={values[field.key] ?? ''}
              >
                {!field.required && <option value="">None</option>}
                {field.options.map((option) => (
                  <option key={option.value ?? option} value={option.value ?? option}>
                    {option.label ?? option}
                  </option>
                ))}
              </select>
            ) : field.type === 'textarea' ? (
              <textarea
                name={field.key}
                rows={4}
                required={field.required}
                maxLength={field.maxLength || 20000}
                defaultValue={values[field.key] ?? ''}
              />
            ) : field.type === 'multiselect' ? (
              <select name={field.key} multiple defaultValue={values[field.key] || []}>
                {field.choices.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                name={field.key}
                type={field.type || 'text'}
                required={field.required}
                maxLength={field.maxLength || 250}
                defaultValue={values[field.key] ?? ''}
              />
            )}
            {field.hint && <small>{field.hint}</small>}
          </label>
        ))}
        {children}
        {error && (
          <p role="alert" className="ws-error">
            {error}
          </p>
        )}
        <div className="ws-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : saveLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export function Confirm({ title, children, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="ws-form">
        <p>{children}</p>
        {error && <p role="alert">{error}</p>}
        <div className="ws-actions">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onClose();
              } catch (error) {
                setError(error.message);
                setBusy(false);
              }
            }}
          >
            Confirm
          </button>
        </div>
      </div>
    </Dialog>
  );
}
export function MemberSelect({ members, value, onChange, label = 'Assignee' }) {
  return (
    <select
      aria-label={label}
      value={value || ''}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{label.startsWith('Filter') ? 'All assignees' : 'Unassigned'}</option>
      {members.map((member) => (
        <option key={member._id} value={member._id}>
          {member.name}
        </option>
      ))}
    </select>
  );
}
