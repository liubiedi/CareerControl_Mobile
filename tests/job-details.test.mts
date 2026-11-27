import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillBlankJobFields, loadJobDetails, parseJobDetails } from '../src/job-details.ts';
import type { OpportunityFields } from '../src/records.ts';

const page = 'https://careers.example.com/jobs/123';
const structured = (value: unknown) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const posting = {
  '@type': 'JobPosting',
  title: 'Solutions Architect',
  url: page,
  hiringOrganization: { '@id': '#company' },
  description: '<p>Design solutions for research &amp; engineering.</p><p>Work with 客户.</p>',
};
const listing = structured({
  '@graph': [{ '@id': '#company', '@type': 'Organization', name: 'Example Labs' }, posting],
});

test('a job posting supplies the role, employer, and readable description', () => {
  const html = '<script type="application/ld+json">{broken}</script>' + listing;
  assert.deepEqual(parseJobDetails(html, page), {
    title: 'Solutions Architect',
    company: 'Example Labs',
    notes: 'Design solutions for research & engineering.\n\nWork with 客户.',
  });
});

test('a public LinkedIn title supplies the company and role without job schema', () => {
  const html = '<meta property="og:title" content="Acme hiring Software Engineer in Test in Singapore | LinkedIn">' +
    '<meta name="description" content="Build tools &amp; work with customers.">';
  assert.deepEqual(parseJobDetails(html, 'https://www.linkedin.com/jobs/view/123'), {
    title: 'Software Engineer in Test', company: 'Acme', notes: 'Build tools & work with customers.',
  });
});

test('pages with multiple jobs use the current listing and reject an ambiguous search page', () => {
  const html = structured([posting, { ...posting, title: 'Another Role', url: '/jobs/456' }]);
  assert.equal(parseJobDetails(html, page).title, 'Solutions Architect');
  assert.deepEqual(parseJobDetails(html, 'https://careers.example.com/jobs'), {});
});

test('link autofill fills blanks and preserves typed fields, job link and stage', async () => {
  const signal = new AbortController().signal;
  const details = await loadJobDetails(page, async (url, options) => {
    assert.equal(url, page);
    assert.equal(options.signal, signal);
    assert.equal(options.credentials, 'omit');
    assert.equal(new Headers(options.headers).has('authorization'), false);
    return new Response(listing, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }, signal);

  const draft: OpportunityFields = {
    title: 'My role title', company: '', notes: 'Already talked to the recruiter.', link: page, stage: 'interview',
  };
  assert.deepEqual(fillBlankJobFields(draft, details), { ...draft, company: 'Example Labs' });
});

test('an inaccessible or sign-in page leaves manual entry available', async () => {
  const signal = new AbortController().signal;
  await assert.rejects(() => loadJobDetails(page, async () => new Response(null, { status: 403 }), signal),
    /enter them manually/);
  await assert.rejects(() => loadJobDetails(page, async () =>
    new Response('<title>Sign in to see this opportunity</title>', { headers: { 'Content-Type': 'text/html' } }),
  signal), /enter them manually/);
  await assert.rejects(() => loadJobDetails('https://name:password@careers.example.com/jobs/123', async () =>
    assert.fail('Credentials in URLs must never be fetched.'), signal), /without sign-in credentials/);
});

test('autofill stops downloading an oversized response after reading the page metadata', async () => {
  const signal = new AbortController().signal;
  let cancelled = false;
  const response = new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(listing + ' '.repeat(1_600_000)));
    },
    cancel() { cancelled = true; },
  }), { headers: { 'Content-Type': 'text/html' } });
  assert.equal((await loadJobDetails(page, async () => response, signal)).title, posting.title);
  assert.equal(cancelled, true);
});
