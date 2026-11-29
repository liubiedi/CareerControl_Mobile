import { z } from 'zod';
import { listingUrl } from './workflow.ts';

export const applicationDraft = z.object({
  cv: z.string().trim().min(1).max(48000),
  coverLetter: z.string().trim().max(12000),
  checks: z.array(z.string().trim().min(1).max(500)).max(10),
}).strict();

export const applicationEmail = z.string().trim().max(254).pipe(z.email());
export const submissionReference = z.string().trim().min(1).max(1500);
export const applicationPacket = applicationDraft.extend({
  revision: z.uuid(),
  destination: listingUrl,
  approvedAt: z.iso.datetime().optional(),
  submission: z.object({ recordedAt: z.iso.datetime(), reference: submissionReference }).strict().optional(),
}).strict().refine(packet => !packet.submission || Boolean(packet.approvedAt));

export type ApplicationDraft = z.infer<typeof applicationDraft>;
export type ApplicationPacket = z.infer<typeof applicationPacket>;

export function applicationIsApproved(packet: ApplicationPacket, revision: string, link: string) {
  return Boolean(packet.approvedAt && packet.revision === revision && packet.destination === link);
}

export function applicationPdfHtml(title: string, content: string) {
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  return `<!doctype html><html><head><meta charset="utf-8">
<style>@page {margin: 0.65in} body {font: 11pt/1.4 sans-serif; color: #172a22}
h1 {font-size: 16pt} p {white-space: pre-wrap; overflow-wrap: anywhere}</style>
</head><body><h1>${escape(title)}</h1><p>${escape(content)}</p></body></html>`;
}

export function applicationHandoff(packet: ApplicationPacket, title: string, company: string) {
  return [
    `Application for ${title} at ${company}`,
    `Approved starting page: ${packet.destination}`,
    'Use these documents to prepare the employer form. Show me the completed form and final destination. Pause before submitting and wait for my explicit instruction. Ask me about any missing, sensitive, or certification answers. If I authorize submission, return the employer’s confirmation or receipt.',
    'CV', packet.cv,
    ...(packet.coverLetter ? ['Cover letter', packet.coverLetter] : []),
  ].join('\n\n');
}
