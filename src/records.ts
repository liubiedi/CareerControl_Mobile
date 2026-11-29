import { z } from 'zod';
import { applicationPacket } from './application.ts';
import { careerWorkflow } from './workflow.ts';

export const stages = ['saved', 'applied', 'interview', 'offer', 'closed'] as const;
export const stageLabels = {
  saved: 'Saved',
  applied: 'Applied',
  interview: 'Interview',
  offer: 'Offer',
  closed: 'Closed',
};

const webLink = z.string().trim().max(1500).refine(value => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
}, 'Enter a complete web link beginning with http:// or https://.');

export const opportunityFields = z.object({
  title: z.string().trim().min(1, 'Enter a role title.').max(180),
  company: z.string().trim().min(1, 'Enter a company.').max(180),
  stage: z.enum(stages),
  link: webLink,
  notes: z.string().max(8000),
}).strict();

export const opportunityRecord = opportunityFields.extend({
  id: z.uuid(),
  updatedAt: z.iso.datetime(),
}).strict();

export const searchCriteria = z.string().max(8000);
export type OpportunityFields = z.infer<typeof opportunityFields>;
export type Opportunity = z.infer<typeof opportunityRecord>;

export const archiveSchema = z.object({
  format: z.literal('career-control-backup'),
  version: z.literal(1),
  salt: z.string().regex(/^[a-f0-9]{64}$/),
  data: z.string().min(56).regex(/^[a-f0-9]+$/).refine(value => value.length % 2 === 0),
}).strict();

export const backupSchema = z.object({
  criteria: searchCriteria,
  opportunities: z.array(opportunityRecord),
  career: careerWorkflow.optional(),
  applications: z.record(z.uuid(), applicationPacket).optional(),
}).strict().refine(value =>
  new Set(value.opportunities.map(record => record.id)).size === value.opportunities.length,
  'The backup contains duplicate opportunity IDs.',
).refine(value => {
  const ids = new Set(value.opportunities.map(row => row.id));
  return Object.keys(value.applications ?? {}).every(id => ids.has(id));
}, 'The backup contains an application without its opportunity.');

export type Backup = z.infer<typeof backupSchema>;
