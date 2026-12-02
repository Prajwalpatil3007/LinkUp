import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { S3Client } from '@aws-sdk/client-s3';
import { MockLanguageModelV4 } from 'ai/test';
process.env.NODE_ENV = 'test';
const { generateAssistant } = await import('../workspace/services.js');
const { localStore } = await import('../config/db.js');
const { putFile, readFile, removeFile, storageStatus, validateUpload } =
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
test('cloud storage uses private generated keys, encryption, download and deletion commands', async () => {
  process.env.S3_BUCKET = 'test-private-bucket';
  process.env.AWS_REGION = 'us-east-1';
  const objects = new Map(),
    calls = [];
  const mocked = mock.method(S3Client.prototype, 'send', async (command) => {
    calls.push(command);
    if (command.constructor.name === 'PutObjectCommand') {
      objects.set(command.input.Key, command.input.Body);
      return {};
    }
    if (command.constructor.name === 'GetObjectCommand')
      return { Body: objects.get(command.input.Key) };
    if (command.constructor.name === 'DeleteObjectCommand') {
      objects.delete(command.input.Key);
      return {};
    }
    throw new Error('Unexpected command');
  });
  try {
    const file = { originalname: 'report.txt', size: 12, buffer: Buffer.from('Private work') };
    const version = await putFile('a'.repeat(24), file);
    assert.equal(storageStatus(), 'cloud');
    assert.match(version.key, /^[a-f\d]{24}\/[a-f\d-]{36}$/);
    assert.equal(calls[0].input.ServerSideEncryption, 'AES256');
    assert.equal(calls[0].input.Bucket, 'test-private-bucket');
    assert.equal((await readFile(version.key)).toString(), 'Private work');
    await removeFile(version.key);
    assert.equal(objects.size, 0);
    await assert.rejects(() => readFile('../private-file'), /Invalid storage key/);
  } finally {
    mocked.mock.restore();
    delete process.env.S3_BUCKET;
    delete process.env.AWS_REGION;
  }
});
test('production refuses unconfigured storage and rejects oversized or mismatched files', async () => {
  process.env.NODE_ENV = 'production';
  try {
    assert.equal(storageStatus(), 'unconfigured');
    await assert.rejects(
      () =>
        putFile('a'.repeat(24), {
          originalname: 'report.txt',
          size: 4,
          buffer: Buffer.from('text'),
        }),
      /Cloud storage is not configured/,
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
  }
});
