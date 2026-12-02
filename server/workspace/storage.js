import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { fail } from './access.js';
const root = fileURLToPath(new URL('../data/workspace-uploads/', import.meta.url));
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
export function storageStatus() {
  return process.env.S3_BUCKET && process.env.AWS_REGION
    ? 'cloud'
    : process.env.NODE_ENV === 'production'
      ? 'unconfigured'
      : 'local-development';
}
function client() {
  return new S3Client({
    region: process.env.AWS_REGION,
    ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true } : {}),
  });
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
  if (storageStatus() === 'unconfigured')
    throw fail(
      503,
      'Cloud storage is not configured. Set S3_BUCKET, AWS_REGION and server-side AWS credentials.',
    );
  if (storageStatus() === 'cloud') {
    await client().send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        Body: file.buffer,
        ContentType: mime,
        ServerSideEncryption: 'AES256',
      }),
    );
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
  if (storageStatus() === 'cloud')
    return (await client().send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key })))
      .Body;
  if (storageStatus() === 'unconfigured') throw fail(503, 'Cloud storage is not configured.');
  return fs.readFile(path.join(root, key));
}
export async function removeFile(key) {
  safeKey(key);
  if (storageStatus() === 'cloud')
    await client().send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
  else if (storageStatus() !== 'unconfigured') await fs.rm(path.join(root, key), { force: true });
}
