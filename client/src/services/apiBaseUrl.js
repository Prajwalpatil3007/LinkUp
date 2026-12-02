// Accept either an API origin or an origin already ending in /api.
export function apiBaseUrl(value = '') {
  const base = value.trim().replace(/\/+$/, '');
  return /\/api$/i.test(base) ? base : `${base}/api`;
}
