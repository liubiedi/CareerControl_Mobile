import { z } from 'zod';
import { jobConditions } from './workflow.ts';

export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const day = z.number().int().min(0).max(6);
export const jobSchedule = z.object({
  days: z.array(day).min(1).max(2).refine(days => new Set(days).size === days.length),
  hour: z.number().int().min(0).max(23),
  provider: z.enum(['openai', 'deepseek']),
  notify: z.boolean(),
}).strict();
export type JobSchedule = z.infer<typeof jobSchedule>;

export const scheduledSearchInput = z.object({
  provider: jobSchedule.shape.provider,
  model: z.object({ key: z.string().min(1), model: z.string() }).strict(),
  searchKey: z.string().min(1).nullable(),
  conditions: jobConditions,
  profile: z.object({
    expertise: z.array(z.string()),
    experience: z.array(z.object({ role: z.string(), highlights: z.array(z.string()) }).strict()),
  }).strict(),
}).strict().refine(input => input.provider !== 'deepseek' || Boolean(input.searchKey));

export function nextScheduledSearch(schedule: JobSchedule, after: number) {
  const today = new Date(after);
  for (let offset = 0; offset <= 7; offset++) {
    const due = new Date(today);
    due.setDate(today.getDate() + offset);
    due.setHours(schedule.hour, 0, 0, 0);
    if (schedule.days.includes(due.getDay()) && due.getTime() > after) return due.getTime();
  }
  throw new Error('Choose at least one day for the schedule.');
}

export function scheduledSearchTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
