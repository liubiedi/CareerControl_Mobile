import { z } from 'zod';

const shortText = z.string().trim().min(1).max(180);

export const jobConditions = z.object({
  roles: shortText,
  location: shortText,
  arrangement: z.string().trim().max(180),
  weeklyHours: z.number().min(1).max(168).nullable(),
  travelWeeks: z.number().min(0).max(52).nullable(),
  currency: z.string().trim().toUpperCase().regex(/^(?:[A-Z]{3})?$/),
  minimumTotal: z.number().min(0).max(100_000_000).nullable(),
  minimumCash: z.number().min(0).max(100_000_000).nullable(),
  boundaries: z.string().trim().max(8000),
}).strict().refine(value => (value.minimumTotal === null && value.minimumCash === null) || value.currency.length === 3,
  { path: ['currency'], message: 'Enter a three-letter currency for your pay requirements.' });

export const masterProfile = z.object({
  masterCv: z.string().trim().min(1).max(48000),
  expertise: z.array(z.object({ skill: shortText, evidence: z.string().trim().min(1).max(800) }).strict()).max(45),
  experience: z.array(z.object({
    role: shortText,
    employer: z.string().trim().max(180),
    period: z.string().trim().max(180),
    highlights: z.array(z.string().trim().min(1).max(800)).max(16),
  }).strict()).max(35),
  questions: z.array(z.string().trim().min(1).max(600)).max(20),
}).strict().refine(value => value.expertise.length > 0 || value.experience.length > 0,
  'A master CV must include at least one expertise or experience entry.');

export const careerWorkflow = z.object({
  conditions: jobConditions.optional(),
  master: masterProfile.optional(),
}).strict();

export const listingUrl = z.url().max(1500).refine(value => {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password;
});

export const jobMatch = z.object({
  title: shortText,
  company: shortText,
  location: z.string().trim().max(180),
  url: listingUrl,
  fit: z.string().trim().min(1).max(1600),
  gaps: z.array(z.string().trim().min(1).max(500)).max(10),
}).strict();

export type JobConditions = z.infer<typeof jobConditions>;
export type MasterProfile = z.infer<typeof masterProfile>;
export type CareerWorkflow = z.infer<typeof careerWorkflow>;
export type JobMatch = z.infer<typeof jobMatch>;

export function listingKey(value: string) {
  const url = new URL(value);
  url.hash = '';
  url.pathname = url.pathname.replace(/\/$/, '');
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.href;
}
