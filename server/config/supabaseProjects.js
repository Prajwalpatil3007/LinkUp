const table = process.env.SUPABASE_PROJECTS_TABLE || 'projects';
const baseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

export const isSupabaseProjectsEnabled = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

async function request(path = '', { method = 'GET', body } = {}) {
  if (!isSupabaseProjectsEnabled()) throw new Error('Supabase project storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  const url = process.env.SUPABASE_URL.replace(/\/$/, '');
  const response = await fetch(`${url}/rest/v1/${process.env.SUPABASE_PROJECTS_TABLE || 'projects'}${path}`, {
    method,
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      // New sb_secret_* API keys are not JWTs and must only be sent as apikey.
      ...(!process.env.SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_')
        ? { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` }
        : {}),
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || payload?.hint || `Supabase project storage returned ${response.status}`);
  return payload;
}

export const listSupabaseProjects = async () => (await request('?select=id,data,created_at,updated_at&order=created_at.desc')).map(row => ({
  ...row.data,
  _id: row.id,
  createdAt: row.created_at,
  updatedAt: row.updated_at
}));

export const insertSupabaseProject = async data => {
  const id = data._id || data.id;
  const [row] = await request('', { method: 'POST', body: [{ id, data }] });
  return { ...row.data, _id: row.id, createdAt: row.created_at, updatedAt: row.updated_at };
};

export const saveSupabaseProject = async data => {
  const id = data._id || data.id;
  const [row] = await request(`?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: { data, updated_at: new Date().toISOString() } });
  return row ? { ...row.data, _id: row.id, createdAt: row.created_at, updatedAt: row.updated_at } : null;
};

export const removeSupabaseProject = async id => {
  const rows = await request(`?id=eq.${encodeURIComponent(id)}&select=id,data`, { method: 'DELETE' });
  return rows[0] ? { ...rows[0].data, _id: rows[0].id } : null;
};
