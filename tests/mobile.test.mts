import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askAi } from '../src/ai.ts';
import { archiveSchema, backupSchema } from '../src/records.ts';

test('an empty workspace and Unicode records are accepted, while duplicate IDs and unsafe links fail', () => {
  const row = {
    id: 'f0765cff-f287-492c-9e86-d4aa9fc2f66c',
    title: 'AI lead',
    company: '会社',
    link: 'https://example.org/job',
    notes: '第一轮 📝',
    stage: 'interview',
    updatedAt: '2026-11-27T00:00:00.000Z',
  };
  assert.deepEqual(backupSchema.parse({ opportunities: [], criteria: '' }), { opportunities: [], criteria: '' });
  assert.equal(backupSchema.parse({ opportunities: [row], criteria: '基準' }).opportunities[0].notes, row.notes);
  assert.equal(backupSchema.safeParse({ opportunities: [row, row], criteria: '' }).success, false);
  assert.equal(backupSchema.safeParse({
    opportunities: [{ ...row, link: 'javascript:alert(1)' }], criteria: '',
  }).success, false);
});

test('the backup format rejects unknown versions and credential fields', () => {
  const backup = { format: 'career-control-backup', version: 1, salt: 'a'.repeat(64), data: 'b'.repeat(70) };
  assert.equal(archiveSchema.safeParse(backup).success, true);
  assert.equal(archiveSchema.safeParse({ ...backup, version: 2 }).success, false);
  assert.equal(archiveSchema.safeParse({ ...backup, data: 'not-ciphertext' }).success, false);
  assert.equal(backupSchema.safeParse({
    opportunities: [], criteria: '', apiKey: 'fixture',
  }).success, false);
});

test('both providers receive only the submitted question and the selected model', async () => {
  const targets = {
    openai: 'https://api.openai.com/v1/chat/completions',
    deepseek: 'https://api.deepseek.com/chat/completions',
  } as const;
  for (const id of ['openai', 'deepseek'] as const) {
    const response = await askAi(id, 'fixture-key', 'test-model', ' Interview questions? ', async (url, init) => {
      assert.equal(url, targets[id]);
      assert.equal(init.redirect, 'error');
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-key');
      const body = JSON.parse(init.body as string);
      assert.equal(body.model, 'test-model');
      assert.deepEqual(body.messages.slice(1), [{ role: 'user', content: 'Interview questions?' }]);
      assert.equal(body[id === 'openai' ? 'max_completion_tokens' : 'max_tokens'], 800);
      return Response.json({ choices: [{ message: { content: 'Ask about scope.' } }], usage: { total_tokens: 15 } });
    });
    assert.deepEqual(response, { text: 'Ask about scope.', tokens: 15, truncated: false });
  }
});

test('provider error details and keys stay out of displayed errors', async () => {
  const key = 'secret-fixture';
  await assert.rejects(
    () => askAi('openai', key, '', 'Help', async () => Response.json({ error: key }, { status: 401 })),
    /OpenAI rejected the key or model access/,
  );
  await assert.rejects(() => askAi('deepseek', key, '', '   ', async () => {
    return assert.fail('Empty requests must never be sent.');
  }), /Enter a question/);
});
