import assert from 'node:assert/strict';
import test from 'node:test';
import { applicationDraft, applicationEmail, applicationHandoff, applicationIsApproved, applicationPacket, applicationPdfHtml } from '../src/application.ts';
import { careerContext, generateApplication } from '../src/career-ai.ts';
import { jobSchedule, nextScheduledSearch, scheduledSearchInput } from '../src/job-schedule.ts';
import { backupSchema } from '../src/records.ts';
import type { MasterProfile } from '../src/workflow.ts';

const master: MasterProfile = {
  masterCv: 'Taylor Applicant\ntaylor@example.com\nDeveloper',
  expertise: [{ skill: 'TypeScript', evidence: 'Built typed APIs at Earlier Employer' }],
  experience: [{ role: 'Developer', employer: 'Earlier Employer', period: '2024–2026', highlights: ['Built typed APIs'] }],
  questions: [],
};
const revision = 'd6822b9e-b565-49f1-94ca-b11ec9c136f1';
const opportunityId = '56d66380-2204-4d7f-8177-2b38968482fa';
const destination = 'https://careers.example.com/jobs/1';
const date = '2026-09-01T00:00:00.000Z';

test('weekly and twice-weekly schedules advance in local time and skip missed windows', () => {
  const monday = new Date(2026, 8, 7, 9).getTime();
  const thursday = new Date(2026, 8, 10, 9).getTime();
  const followingMonday = new Date(2026, 8, 14, 9).getTime();
  const weekly = jobSchedule.parse({ days: [1], hour: 9, provider: 'openai', notify: false });
  const twice = jobSchedule.parse({ ...weekly, days: [1, 4] });
  assert.equal(nextScheduledSearch(weekly, monday - 1), monday);
  assert.equal(nextScheduledSearch(weekly, monday), followingMonday);
  assert.equal(nextScheduledSearch(twice, monday), thursday);
  assert.equal(nextScheduledSearch(twice, new Date(2026, 8, 11, 18).getTime()), followingMonday);
  assert.equal(jobSchedule.safeParse({ ...weekly, days: [1, 1] }).success, false);
  assert.equal(jobSchedule.safeParse({ ...weekly, hour: 24 }).success, false);
});

test('a shared search snapshot contains skills and highlights and rejects unused master CV fields', () => {
  const profile = careerContext(master);
  assert.deepEqual(profile, { expertise: ['TypeScript'], experience: [{ role: 'Developer', highlights: ['Built typed APIs'] }] });
  assert.doesNotMatch(JSON.stringify(profile), /Taylor|Earlier Employer|example.com/);
  assert.equal(scheduledSearchInput.shape.profile.safeParse({ ...profile, masterCv: master.masterCv }).success, false);
});

test('a packet approval covers one version and an exact HTTPS destination', () => {
  const draft = { cv: 'Approved CV', coverLetter: 'Cover letter', checks: [] };
  const packet = applicationPacket.parse({ ...draft, revision, destination, approvedAt: date });
  assert.equal(applicationIsApproved(packet, revision, destination), true);
  assert.equal(applicationIsApproved(packet, revision, 'https://different.example.com/apply'), false);
  assert.equal(applicationIsApproved(packet, opportunityId, destination), false);
  assert.equal(applicationIsApproved({ ...packet, approvedAt: undefined }, revision, destination), false);
  assert.equal(applicationPacket.safeParse({ ...packet, destination: 'https://user:password@careers.example.com/job' }).success, false);
  assert.equal(applicationPacket.safeParse({
    ...packet, approvedAt: undefined, submission: { recordedAt: date, reference: 'receipt' },
  }).success, false);
  assert.match(applicationHandoff(packet, 'Developer', 'Example'), /Pause before submitting/);
  assert.doesNotMatch(applicationPdfHtml('CV', '<script>alert(1)</script>'), /<script>/);
  assert.equal(applicationEmail.safeParse('jobs@example.com, other@example.com').success, false);
});

test('encrypted backup payload shapes retain approvals and reject orphaned application records', () => {
  const packet = { revision, destination, cv: 'CV', coverLetter: '', checks: [], approvedAt: date,
    submission: { recordedAt: date, reference: 'JR-12' } };
  const role = { id: opportunityId, title: 'Developer', company: 'Example', stage: 'applied', link: destination,
    notes: '', updatedAt: date };
  const payload = { criteria: '', opportunities: [role], applications: { [opportunityId]: packet } };
  assert.deepEqual(backupSchema.parse(payload).applications?.[opportunityId], packet);
  assert.equal(backupSchema.safeParse({ ...payload, opportunities: [] }).success, false);
  assert.equal(backupSchema.safeParse({ ...payload, applications: undefined }).success, true);
});

test('both AI providers tailor a draft from the selected role and reviewed profile', async () => {
  const draft = { cv: 'Developer\nBuilt typed APIs', coverLetter: 'Dear hiring team', checks: ['Confirm sponsorship'] };
  const role = { title: 'Engineer', company: 'Example', notes: 'TypeScript is required' };
  for (const provider of ['openai', 'deepseek'] as const) {
    const result = await generateApplication(provider, { key: 'test-key', model: '' }, master, role,
      async (url, init) => {
        assert.match(String(url), new RegExp(provider));
        const body = JSON.parse(String(init.body));
        assert.deepEqual(JSON.parse(body.messages[1].content), { master, role });
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(draft) } }] }));
      }, new AbortController().signal);
    assert.deepEqual(result, draft);
  }
  assert.equal(applicationDraft.safeParse({ ...draft, fictionalQualifications: true }).success, false);
});
