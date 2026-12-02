import React from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  Plus,
  MessageSquare,
  Users,
  Flag,
} from 'lucide-react';
import { PageTitle, Empty, dateLabel, overdue, Avatar } from './common';
export function Stats({ analytics }) {
  return (
    <div className="ws-stats">
      {[
        ['Total tasks', analytics.total, CheckCircle2],
        ['Completed', analytics.completed, CheckCircle2],
        ['Pending', analytics.pending, Clock],
        ['Overdue', analytics.overdue, AlertCircle],
      ].map(([label, value, Icon]) => (
        <div className="ws-stat" key={label}>
          <div className="ws-between">
            <span>{label}</span>
            <Icon size={18} />
          </div>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function Overview({ data, base, manage }) {
  const project = data.project;
  const upcoming = [
    ...data.tasks.filter((task) => task.status !== 'Completed'),
    ...data.milestones.filter((item) => !item.completed),
  ]
    .filter((item) => item.deadline)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .slice(0, 5);
  return (
    <>
      <PageTitle
        title="Project overview"
        description="One shared space. A clearer way to build together."
      >
        <Link className="btn btn-ghost" to={`${base}/team`}>
          <Users size={16} />
          View team
        </Link>
        {manage && (
          <Link className="btn btn-primary" to={`${base}/tasks`}>
            <Plus size={16} />
            Manage tasks
          </Link>
        )}
      </PageTitle>
      <section className="ws-project-hero">
        {project.coverImage && (
          <img className="ws-cover" src={project.coverImage} alt="Project cover" />
        )}
        <div className="ws-hero-body">
          <span className="ws-kicker">{project.category}</span>
          <h2>{project.title}</h2>
          <p>{project.description}</p>
          <div className="ws-tags">
            {(project.technologies?.length ? project.technologies : project.requiredSkills)?.map(
              (value) => (
                <span key={value}>{value}</span>
              ),
            )}
          </div>
          <div className="ws-hero-meta">
            <span>
              <Calendar size={16} />
              Started {dateLabel(project.startDate)}
            </span>
            <span>
              <Flag size={16} />
              Due {dateLabel(project.deadline)}
            </span>
            <span>
              {project.status} · {project.visibility || 'Public'}
            </span>
          </div>
        </div>
        <div className="ws-progress-ring">
          <svg
            viewBox="0 0 100 100"
            role="img"
            aria-label={`${data.analytics.completion} percent complete`}
          >
            <circle cx="50" cy="50" r="42" fill="none" stroke="#e4edf1" strokeWidth="7" />
            <circle
              cx="50"
              cy="50"
              r="42"
              fill="none"
              stroke="#176B87"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={`${data.analytics.completion * 2.639} 264`}
              transform="rotate(-90 50 50)"
            />
          </svg>
          <div>
            <strong>{data.analytics.completion}%</strong>
            <span>Complete</span>
          </div>
        </div>
      </section>
      <Stats analytics={data.analytics} />
      <div className="ws-grid-2">
        <section className="ws-card">
          <div className="ws-between">
            <h3>Upcoming deadlines</h3>
            <Link to={`${base}/timeline`}>View timeline</Link>
          </div>
          {upcoming.length ? (
            upcoming.map((item) => (
              <div key={item._id} className="ws-list-row">
                <div>
                  <strong>{item.title}</strong>
                  <p>
                    {data.members.find((member) => member._id === (item.assignee || item.owner))
                      ?.name || 'Team milestone'}
                  </p>
                </div>
                <span className={overdue(item) ? 'ws-overdue' : ''}>
                  {dateLabel(item.deadline)}
                </span>
              </div>
            ))
          ) : (
            <Empty title="A clear horizon">
              Set deadlines on tasks and milestones to see them here.
            </Empty>
          )}
        </section>
        <section className="ws-card">
          <div className="ws-between">
            <h3>Recent activity</h3>
            <Link to={`${base}/analytics`}>View activity</Link>
          </div>
          {data.activities.length ? (
            data.activities.slice(0, 6).map((item) => (
              <div className="ws-activity" key={item._id}>
                <span className="ws-activity-line" />
                <div>
                  <p>
                    <strong>
                      {data.members.find((member) => member._id === item.createdBy)?.name ||
                        'Team member'}
                    </strong>{' '}
                    · {item.action}
                  </p>
                  <small>{new Date(item.createdAt).toLocaleString()}</small>
                </div>
              </div>
            ))
          ) : (
            <Empty title="Your story starts here">
              Project changes will create a shared activity history.
            </Empty>
          )}
        </section>
        <section className="ws-card">
          <div className="ws-between">
            <h3>Recent discussions</h3>
            <Link to={`${base}/discussions`}>Open discussions</Link>
          </div>
          {data.discussions.slice(0, 3).map((item) => (
            <Link className="ws-list-row" key={item._id} to={`${base}/discussions`}>
              <div>
                <strong>{item.title}</strong>
                <p>
                  #{item.category} · {item.replies.length} replies
                </p>
              </div>
              <MessageSquare size={18} />
            </Link>
          ))}
          {!data.discussions.length && (
            <Empty title="What should we talk about?">
              Start a discussion to bring the team into a decision.
            </Empty>
          )}
        </section>
        <section className="ws-card">
          <div className="ws-between">
            <h3>The team</h3>
            <Link to={`${base}/team`}>Manage team</Link>
          </div>
          {data.members.slice(0, 5).map((member) => (
            <div key={member._id} className="ws-list-row">
              <div className="ws-member">
                <Avatar member={member} />
                <div>
                  <strong>{member.name}</strong>
                  <p>{member.role}</p>
                </div>
              </div>
              <span className={`ws-presence ${data.online.includes(member._id) ? 'online' : ''}`} />
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
export function Analytics({ data }) {
  const analytics = data.analytics;
  const max = Math.max(1, ...analytics.weeklyActivity.map((day) => day.completed));
  return (
    <>
      <PageTitle
        title="Project analytics"
        description="Understand the work, using actual task and milestone data."
      />
      <Stats analytics={analytics} />
      <div className="ws-grid-2">
        <section className="ws-card">
          <h3>Project completion</h3>
          <strong className="ws-large-number">{analytics.completion}%</strong>
          <div className="ws-progress">
            <span style={{ width: `${analytics.completion}%` }} />
          </div>
          <p>
            {analytics.completed} of {analytics.total} tasks and {analytics.milestoneDone} of{' '}
            {analytics.milestones} milestones completed. Each task and milestone counts equally.
          </p>
        </section>
        <section className="ws-card">
          <h3>Tasks by priority</h3>
          {analytics.priorities.map((item) => (
            <div className="ws-bar-row" key={item.name}>
              <span>{item.name}</span>
              <div className="ws-progress">
                <span style={{ width: `${(item.count / Math.max(1, analytics.total)) * 100}%` }} />
              </div>
              <strong>{item.count}</strong>
            </div>
          ))}
        </section>
        <section className="ws-card">
          <h3>Completed work this week</h3>
          <div
            className="ws-weekly-chart"
            role="img"
            aria-label={analytics.weeklyActivity
              .map((day) => `${day.day}: ${day.completed} tasks completed`)
              .join('; ')}
          >
            {analytics.weeklyActivity.map((day) => (
              <div key={day.day}>
                <strong>{day.completed}</strong>
                <div style={{ height: `${Math.max(2, (day.completed / max) * 120)}px` }} />
                <span>{new Date(day.day).toLocaleDateString(undefined, { weekday: 'short' })}</span>
              </div>
            ))}
          </div>
          <p>Completed tasks by completion date. Reopened tasks are excluded.</p>
        </section>
        <section className="ws-card">
          <h3>Tasks by team member</h3>
          <p>
            Task ownership and completed assignments. This measures recorded work, rather than time
            spent or individual effort.
          </p>
          <table className="ws-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Assigned</th>
                <th>Completed</th>
              </tr>
            </thead>
            <tbody>
              {analytics.contributions.map((member) => (
                <tr key={member.name}>
                  <td>{member.name}</td>
                  <td>{member.assigned}</td>
                  <td>{member.completed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <section className="ws-card">
        <h3>Activity history</h3>
        {data.activities.map((item) => (
          <div className="ws-list-row" key={item._id}>
            <div>
              <strong>{item.action}</strong>
              <p>
                {data.members.find((member) => member._id === item.createdBy)?.name ||
                  'Former member'}
              </p>
            </div>
            <time>{new Date(item.createdAt).toLocaleString()}</time>
          </div>
        ))}
        {!data.activities.length && (
          <Empty title="No activity yet">Changes to project work will appear here.</Empty>
        )}
      </section>
    </>
  );
}
