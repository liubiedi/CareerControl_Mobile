import assert from 'node:assert/strict';
import { test } from 'node:test';
import { careerContext, generateMasterCv, runJobSearch } from '../src/career-ai.ts';
import { backupSchema } from '../src/records.ts';
import { jobConditions, listingKey, type MasterProfile } from '../src/workflow.ts';

const signal = new AbortController().signal;
const key = { key: 'fixture-key', model: '' };
const profile: MasterProfile = {
  masterCv: 'Private CV, candidate@example.com',
  expertise: [{ skill: 'Workflow automation', evidence: 'Designed a purchase workflow.' }],
  experience: [{ role: 'Delivery lead', employer: 'Example', period: '2020–2025', highlights: ['Led a rollout.'] }],
  questions: ['Confirm rollout date.'],
};
const conditions = jobConditions.parse({
  roles: 'Delivery lead', location: 'Singapore', arrangement: 'Hybrid', weeklyHours: 45,
  travelWeeks: 4, currency: 'sgd', minimumTotal: 150000, minimumCash: null, boundaries: 'Protect weekends',
});
const primaryUrl = 'https://employer.example/jobs?posting=123';
const match = {
  title: 'Delivery lead', company: 'Employer', location: 'Singapore', url: primaryUrl,
  fit: 'Matches the rollout experience.', gaps: ['Salary is unlisted.'],
};
const responseItem = (value: object) => ({ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] });

test('conditions require roles and location, and pay amounts require currency', () => {
  assert.equal(conditions.currency, 'SGD');
  assert.equal(jobConditions.safeParse({ ...conditions, location: '' }).success, false);
  assert.equal(jobConditions.safeParse({ ...conditions, currency: '' }).success, false);
});

test('master CV generation sends the selected source to the chosen AI endpoint', async () => {
  const cv = { filename: 'cv.pdf', fileData: 'data:application/pdf;base64,fixture' };
  assert.deepEqual(await generateMasterCv('openai', key, cv, async (url, request) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(request.body as string);
    assert.equal(body.store, false);
    assert.ok(body.input[0].content.some((part: { file_data?: string }) => part.file_data === cv.fileData));
    return Response.json({ output: [responseItem(profile)] });
  }, signal), profile);
  assert.deepEqual(await generateMasterCv('deepseek', key, { text: 'Source CV' }, async (url, request) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(JSON.parse(request.body as string).messages[1].content, 'Source CV');
    return Response.json({ choices: [{ message: { content: JSON.stringify(profile) } }] });
  }, signal), profile);
  await assert.rejects(() => generateMasterCv('deepseek', key, cv, async () =>
    assert.fail('The document belongs with the supported provider.'), signal), /Use OpenAI for PDF and DOCX/);
});

test('live search sends conditions and relevant experience and filters unsourced matches', async () => {
  const results = await runJobSearch({ provider: 'openai', model: key, searchKey: null, conditions, profile: careerContext(profile) }, async (url, request) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(request.body as string);
    assert.equal(body.tools[0].type, 'web_search');
    assert.equal(body.store, false);
    const input = JSON.parse(body.input);
    assert.deepEqual(input.conditions, conditions);
    assert.deepEqual(input.career.experience, [{ role: 'Delivery lead', highlights: ['Led a rollout.'] }]);
    assert.doesNotMatch(body.input, /candidate@example\.com/);
    return Response.json({ output: [
      { type: 'web_search_call', status: 'completed', action: { sources: [{ url: primaryUrl + '&utm_source=search' }] } },
      responseItem({ matches: [match, { ...match, url: 'https://employer.example/jobs?posting=456' }, match] }),
    ] });
  }, signal);
  assert.deepEqual(results, [{ ...match, url: primaryUrl + '&utm_source=search' }]);
  assert.notEqual(listingKey(primaryUrl), listingKey('https://employer.example/jobs?posting=456'));
});

test('job matches require a completed web search', async () => {
  await assert.rejects(() => runJobSearch({ provider: 'openai', model: key, searchKey: null, conditions, profile: careerContext(profile) },
    async () => Response.json({ output: [responseItem({ matches: [match] })] }), signal),
  /did not complete a live web search/);
});

test('protected backups include career setup and continue accepting old backups', () => {
  const oldBackup = { criteria: 'Old preferences', opportunities: [] };
  assert.deepEqual(backupSchema.parse(oldBackup), oldBackup);
  const backup = { ...oldBackup, career: { conditions, master: profile } };
  assert.deepEqual(backupSchema.parse(backup), backup);
});


test('Tavily searches for both models while receiving only role and location', async () => {
  const source = { url: primaryUrl, title: 'Delivery lead opening', content: 'Lead the rollout in Singapore.' };
  const other = { ...match, url: 'https://employer.example/jobs?posting=456' };
  for (const provider of ['openai', 'deepseek'] as const) {
    let calls = 0;
    const matches = await runJobSearch({ provider, model: key, searchKey: 'fixture-search-key', conditions, profile: careerContext(profile) }, async (url, request) => {
      const headers = new Headers(request.headers);
      const body = JSON.parse(request.body as string);
      assert.equal(request.signal, signal);
      if (++calls === 1) {
        assert.equal(url, 'https://api.tavily.com/search');
        assert.equal(headers.get('authorization'), 'Bearer fixture-search-key');
        assert.equal(body.query, 'Delivery lead Singapore job vacancies careers');
        assert.equal(body.include_raw_content, false);
        assert.doesNotMatch(request.body as string, /candidate@example\.com|Led a rollout|150000/);
        return Response.json({ results: [source, { ...source, url: primaryUrl + '&utm_source=tracker' }] });
      }
      assert.equal(url, `https://api.${provider}.com/${provider === 'openai' ? 'v1/' : ''}chat/completions`);
      assert.equal(headers.get('authorization'), 'Bearer fixture-key');
      const context = JSON.parse(body.messages[1].content);
      assert.deepEqual(context.conditions, conditions);
      assert.deepEqual(context.listings, [{ url: source.url, title: source.title, excerpt: source.content }]);
      assert.deepEqual(context.career.experience, [{ role: 'Delivery lead', highlights: ['Led a rollout.'] }]);
      assert.doesNotMatch(request.body as string, /candidate@example\.com|fixture-search-key/);
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        matches: [{ ...match, url: primaryUrl + '&utm_source=llm' }, other, match],
      }) } }] });
    }, signal);
    assert.equal(calls, 2);
    assert.deepEqual(matches, [match]);
  }
});

test('an empty Tavily result skips model ranking', async () => {
  let calls = 0;
  const result = await runJobSearch({ provider: 'deepseek', model: key, searchKey: 'fixture-search-key', conditions, profile: careerContext(profile) }, async () => {
    calls++;
    return Response.json({ results: [{ title: 'Invalid link', url: 'http://example.org/job' }] });
  }, signal);
  assert.deepEqual(result, []);
  assert.equal(calls, 1);
});

test('Tavily key errors are reported without model calls', async () => {
  let calls = 0;
  await assert.rejects(() => runJobSearch({ provider: 'deepseek', model: key, searchKey: 'fixture-search-key', conditions, profile: careerContext(profile) }, async () => {
    calls++;
    return new Response(null, { status: 401 });
  }, signal), /Tavily rejected the API key/);
  assert.equal(calls, 1);
});
