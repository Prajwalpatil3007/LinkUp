import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail } from './access.js';

const root = fileURLToPath(new URL('../data/workspace-uploads/', import.meta.url));
const defaultBucket = 'linkup-project-files';
const types = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword',
  ppt: 'application/vnd.ms-powerpoint',
  xls: 'application/vnd.ms-excel',
  txt: 'text/plain',
  md: 'text/plain',
  csv: 'text/plain',
  json: 'text/plain',
  js: 'text/plain',
  jsx: 'text/plain',
  ts: 'text/plain',
  tsx: 'text/plain',
  py: 'text/plain',
  java: 'text/plain',
  c: 'text/plain',
  cpp: 'text/plain',
  css: 'text/plain',
  html: 'text/plain',
  yaml: 'text/plain',
  yml: 'text/plain',
  sql: 'text/plain',
  ipynb: 'text/plain',
};

const configured = () =>
  [process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY].every((value) =>
    value?.trim(),
  );

export function storageStatus() {
  return configured()
    ? 'cloud'
    : process.env.NODE_ENV === 'production'
      ? 'unconfigured'
      : 'local-development';
}

function config() {
  if (!configured())
    throw fail(
      503,
      'Supabase Storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the backend.',
    );
  const url = process.env.SUPABASE_URL.trim().replace(/\/+$/, '');
  try {
    if (!['https:', 'http:'].includes(new URL(url).protocol)) throw new Error('invalid protocol');
  } catch {
    throw fail(503, 'SUPABASE_URL must be a valid Supabase project URL.');
  }
  return {
    url,
    key: process.env.SUPABASE_SERVICE_ROLE_KEY.trim(),
    bucket: (process.env.SUPABASE_STORAGE_BUCKET || defaultBucket).trim(),
  };
}

function encodedPath(key) {
  return key.split('/').map(encodeURIComponent).join('/');
}

async function storageRequest(pathname, options = {}) {
  const { url, key } = config();
  let response;
  try {
    response = await fetch(`${url}/storage/v1/${pathname}`, {
      ...options,
      headers: {
        apikey: key,
        // New sb_secret_* API keys are not JWTs; sending them as Bearer tokens
        // makes Storage reject the request. Legacy service_role keys are JWTs.
        ...(!key.startsWith('sb_') ? { Authorization: `Bearer ${key}` } : {}),
        ...(options.body && !Buffer.isBuffer(options.body)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...options.headers,
      },
    });
  } catch {
    throw fail(
      502,
      'Could not connect to Supabase Storage. Check the project URL and backend network access.',
    );
  }
  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json();
      detail = body.message || body.error || body.msg || '';
    } catch {
      // Keep provider responses that are not JSON from leaking into the UI.
    }
    throw fail(
      response.status >= 500 ? 502 : response.status,
      `Supabase Storage request failed (${response.status})${detail ? `: ${detail}` : '.'}`,
    );
  }
  return response;
}

function objectPath(key) {
  const { bucket } = config();
  return `object/${encodeURIComponent(bucket)}/${encodedPath(key)}`;
}

export function validateUpload(file) {
  if (!file || file.size === 0 || file.size > 20 * 1024 * 1024)
    throw fail(400, 'Choose a file between 1 byte and 20 MB.');
  const extension = path.extname(file.originalname).slice(1).toLowerCase();
  const mime = types[extension];
  if (!mime) throw fail(400, 'This file type is not supported.');
  const hex = file.buffer.subarray(0, 8).toString('hex');
  const valid =
    extension === 'pdf'
      ? file.buffer.subarray(0, 5).toString() === '%PDF-'
      : ['zip', 'docx', 'pptx', 'xlsx'].includes(extension)
        ? hex.startsWith('504b0304')
        : ['doc', 'ppt', 'xls'].includes(extension)
          ? hex === 'd0cf11e0a1b11ae1'
          : ['jpg', 'jpeg'].includes(extension)
            ? hex.startsWith('ffd8ff')
            : extension === 'png'
              ? hex === '89504e470d0a1a0a'
              : extension === 'gif'
                ? file.buffer.subarray(0, 3).toString() === 'GIF'
                : extension === 'webp'
                  ? file.buffer.subarray(8, 12).toString() === 'WEBP'
                  : !file.buffer.includes(0);
  if (!valid) throw fail(400, 'The file contents do not match its extension.');
  return mime;
}

export async function putFile(projectId, file) {
  const mime = validateUpload(file);
  const key = `${projectId}/${randomUUID()}`;
  if (storageStatus() === 'unconfigured') config();
  if (storageStatus() === 'cloud') {
    await storageRequest(objectPath(key), {
      method: 'POST',
      headers: { 'Content-Type': mime, 'x-upsert': 'false' },
      body: file.buffer,
    });
  } else {
    await fs.mkdir(path.join(root, projectId), { recursive: true });
    await fs.writeFile(path.join(root, key), file.buffer);
  }
  return { key, size: file.size, mime };
}

function safeKey(key) {
  if (!/^[a-f\d]{24}\/[a-f\d-]{36}$/i.test(key)) throw fail(400, 'Invalid storage key.');
  return key;
}

export async function readFile(key) {
  safeKey(key);
  if (storageStatus() === 'unconfigured') config();
  if (storageStatus() === 'cloud') {
    const response = await storageRequest(objectPath(key));
    return Buffer.from(await response.arrayBuffer());
  }
  return fs.readFile(path.join(root, key));
}

export async function signedFileUrl(key, { name, inline = false } = {}) {
  safeKey(key);
  if (storageStatus() === 'unconfigured') config();
  if (storageStatus() !== 'cloud') return null;
  const { url } = config();
  const response = await storageRequest(
    `object/sign/${encodeURIComponent(config().bucket)}/${encodedPath(key)}`,
    {
      method: 'POST',
      body: JSON.stringify({ expiresIn: 300 }),
    },
  );
  const result = await response.json();
  const signedPath = result.signedURL || result.signedUrl;
  if (typeof signedPath !== 'string')
    throw fail(502, 'Supabase Storage did not return a signed file URL.');
  const signedUrl = /^https?:\/\//i.test(signedPath)
    ? new URL(signedPath)
    : new URL(`/storage/v1${signedPath.startsWith('/') ? signedPath : `/${signedPath}`}`, `${url}/`);
  if (!inline && name) signedUrl.searchParams.set('download', String(name).replace(/[\r\n]/g, '_'));
  return signedUrl.toString();
}

export async function removeFile(key) {
  safeKey(key);
  if (storageStatus() === 'unconfigured') config();
  if (storageStatus() === 'cloud') {
    const { bucket } = config();
    await storageRequest(`object/${encodeURIComponent(bucket)}`, {
      method: 'DELETE',
      body: JSON.stringify({ prefixes: [key] }),
    });
  } else {
    await fs.rm(path.join(root, key), { force: true });
  }
}
