import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { MockLanguageModelV4 } from 'ai/test';
process.env.NODE_ENV = 'test';
const { generateAssistant } = await import('../workspace/services.js');
const { localStore } = await import('../config/db.js');
const { putFile, readFile, removeFile, signedFileUrl, storageStatus, validateUpload } =
  await import('../workspace/storage.js');
function model(text) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 20, text: 20, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}
test('AI SDK generates draft text in each non-task mode with a mock provider', async () => {
  for (const mode of ['plan', 'documentation', 'research', 'code', 'summary', 'presentation']) {
    const provider = model(`Draft for ${mode}`);
    const result = await generateAssistant(
      { mode, prompt: 'Help the project team' },
      { title: 'Test project', tasks: [] },
      provider,
    );
    assert.equal(result.text, `Draft for ${mode}`);
    assert.match(JSON.stringify(provider.doGenerateCalls[0].prompt), /Test project/);
  }
});
test('AI task suggestions are structured, validated drafts and never save themselves', async () => {
  const before = JSON.stringify(localStore.data);
  const result = await generateAssistant(
    { mode: 'tasks', prompt: 'Break down the research' },
    {},
    model(
      JSON.stringify({
        tasks: [
          {
            title: 'Review references',
            description: 'Check the first five sources',
            priority: 'High',
          },
        ],
      }),
    ),
  );
  assert.equal(result.draft.tasks[0].title, 'Review references');
  assert.equal(JSON.stringify(localStore.data), before);
  await assert.rejects(() =>
    generateAssistant(
      { mode: 'tasks', prompt: 'Generate tasks' },
      {},
      model(
        JSON.stringify({
          tasks: [{ title: 'Bad task', description: 'Invalid priority', priority: 'Extreme' }],
        }),
      ),
    ),
  );
});
test('Supabase Storage uses private project-scoped keys, signed links and deletion', async () => {
  process.env.SUPABASE_URL = 'https://linkup-test.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-server-secret';
  process.env.SUPABASE_STORAGE_BUCKET = 'test-private-bucket';
  const objects = new Map(),
    calls = [];
  const mocked = mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input);
    calls.push({ url, options });
    const parts = decodeURIComponent(url.pathname).split('/');
    const bucketIndex = parts.indexOf('test-private-bucket');
    const key = parts.slice(bucketIndex + 1).join('/');
    if (options.method === 'POST' && !url.pathname.includes('/sign/')) {
      objects.set(key, options.body);
      return new Response('{}', { status: 200 });
    }
    if (options.method === 'POST' && url.pathname.includes('/sign/')) {
      return new Response(JSON.stringify({ signedURL: `/object/sign/test-private-bucket/${key}?token=test-token` }), { status: 200 });
    }
    if (!options.method || options.method === 'GET')
      return new Response(objects.get(key) || 'missing', { status: objects.has(key) ? 200 : 404 });
    if (options.method === 'DELETE') {
      const { prefixes } = JSON.parse(options.body);
      prefixes.forEach((prefix) => objects.delete(prefix));
      return new Response('{}', { status: 200 });
    }
    throw new Error('Unexpected Storage API request');
  });
  try {
    const file = { originalname: 'report.txt', size: 12, buffer: Buffer.from('Private work') };
    const version = await putFile('a'.repeat(24), file);
    assert.equal(storageStatus(), 'cloud');
    assert.match(version.key, /^[a-f\d]{24}\/[a-f\d-]{36}$/);
    assert.match(calls[0].url.pathname, /test-private-bucket/);
    assert.equal(calls[0].options.headers['Content-Type'], 'text/plain');
    assert.equal(calls[0].options.headers.Authorization, 'Bearer test-server-secret');
    assert.equal((await readFile(version.key)).toString(), 'Private work');
    const url = await signedFileUrl(version.key, {
      name: 'report.txt',
      inline: true,
    });
    const signed = new URL(url);
    assert.equal(signed.searchParams.get('token'), 'test-token');
    assert.equal(signed.searchParams.has('download'), false);
    const download = new URL(await signedFileUrl(version.key, { name: 'report.txt' }));
    assert.equal(download.searchParams.get('download'), 'report.txt');
    await removeFile(version.key);
    assert.equal(objects.size, 0);
    await assert.rejects(() => readFile('../private-file'), /Invalid storage key/);
  } finally {
    mocked.mock.restore();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_STORAGE_BUCKET;
  }
});
test('production refuses unconfigured storage and rejects oversized or mismatched files', async () => {
  process.env.NODE_ENV = 'production';
  try {
    process.env.SUPABASE_URL = 'https://linkup-test.supabase.co';
    process.env.SUPABASE_STORAGE_BUCKET = 'test-private-bucket';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    assert.equal(storageStatus(), 'unconfigured');
    await assert.rejects(
      () =>
        putFile('a'.repeat(24), {
          originalname: 'report.txt',
          size: 4,
          buffer: Buffer.from('text'),
        }),
      /Supabase Storage is not configured/,
    );
    assert.throws(
      () => validateUpload({ originalname: 'report.pdf', size: 4, buffer: Buffer.from('text') }),
      /contents do not match/,
    );
    assert.throws(
      () =>
        validateUpload({
          originalname: 'large.txt',
          size: 21 * 1024 * 1024,
          buffer: Buffer.from('text'),
        }),
      /20 MB/,
    );
  } finally {
    process.env.NODE_ENV = 'test';
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_STORAGE_BUCKET;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
});

