import { Parser } from 'htmlparser2';
import { opportunityFields, type OpportunityFields } from './records.ts';

type JobDetails = Partial<Pick<OpportunityFields, 'title' | 'company' | 'notes'>>;
type JsonObject = Record<string, unknown>;
type RequestPage = (url: string, options: RequestInit) => Promise<Response>;

const maxPageBytes = 1_500_000;
const descriptionBlocks = new Set(['br', 'div', 'li', 'p', 'h1', 'h2', 'h3', 'h4']);
const unavailable = 'No job details were available from this link. You can enter them manually.';

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readText(value: unknown, limit: number) {
  if (typeof value !== 'string') return undefined;
  const chunks: string[] = [];
  let hidden = false;
  const parser = new Parser({
    onopentag(name) {
      if (name === 'script' || name === 'style') hidden = true;
      if (descriptionBlocks.has(name)) chunks.push('\n');
    },
    ontext(text) {
      if (!hidden) chunks.push(text);
    },
    onclosetag(name) {
      if (name === 'script' || name === 'style') hidden = false;
      if (descriptionBlocks.has(name)) chunks.push('\n');
    },
  });
  parser.end(value);
  return chunks.join('').replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, limit).trimEnd() || undefined;
}

function normalizeUrl(value: unknown, base: string) {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value, base);
    return url.origin + url.pathname.replace(/\/$/, '');
  } catch {
    return undefined;
  }
}

function findPosting(roots: unknown[], pageUrl: string) {
  const objects: JsonObject[] = [];
  const queue = [...roots];
  while (queue.length) {
    const entry = queue.pop();
    if (Array.isArray(entry)) {
      for (const item of entry) queue.push(item);
    } else if (isObject(entry)) {
      objects.push(entry);
      queue.push(entry['@graph'], entry.mainEntity);
    }
  }

  const postings = objects.filter(entry =>
    [entry['@type']].flat().some(type =>
      typeof type === 'string' && /^(?:https?:\/\/schema\.org\/)?JobPosting$/.test(type)),
  );
  const canonical = normalizeUrl(pageUrl, pageUrl);
  const matching = postings.filter(entry =>
    [entry.url, entry['@id']].some(value => normalizeUrl(value, pageUrl) === canonical),
  );
  const posting = postings.length === 1 ? postings[0] : matching.length === 1 ? matching[0] : undefined;
  const employer = posting?.hiringOrganization;
  const organization = isObject(employer) && typeof employer['@id'] === 'string'
    ? objects.find(entry => entry['@id'] === employer['@id'] && typeof entry.name === 'string') ?? employer
    : employer;
  return {
    posting,
    ambiguous: !posting && postings.length > 1,
    company: readText(isObject(organization) ? organization.name : organization, 180),
  };
}

function metadataNames(value: string, hostname: string) {
  const title = value.split(' | ')[0]?.trim() ?? '';
  if (hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com')) {
    const linkedin = /^(.+?) hiring (.+) in .+$/i.exec(title) ?? /^(.+?) hiring (.+)$/i.exec(title);
    if (linkedin) return { company: linkedin[1], title: linkedin[2] };
  }
  if (['jobs.lever.co', 'jobs.eu.lever.co'].includes(hostname)) {
    const lever = /^(.+?) - (.+)$/.exec(title);
    if (lever) return { company: lever[1], title: lever[2] };
  }
  const explicit = /^(.+) at (.+)$/i.exec(title.replace(/^Job Application for /i, ''));
  if (explicit) return { title: explicit[1], company: explicit[2] };
  return {};
}

export function parseJobDetails(html: string, pageUrl: string): JobDetails {
  const structuredData: unknown[] = [];
  const metadata = new Map<string, string>();
  let pageTitle = '';
  let capture: 'script' | 'title' | undefined;
  let chunks: string[] = [];
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === 'title' || (name === 'script' && /^application\/ld\+json(?:\s*;|$)/i.test(attrs.type ?? ''))) {
        capture = name;
        chunks = [];
      }
      if (name === 'meta') {
        const field = (attrs.property ?? attrs.name)?.toLowerCase();
        if (field && attrs.content && !metadata.has(field)) metadata.set(field, attrs.content);
      }
    },
    ontext(text) {
      if (capture) chunks.push(text);
    },
    onclosetag(name) {
      if (name !== capture) return;
      if (capture === 'title') pageTitle = chunks.join('');
      if (capture === 'script') {
        try { structuredData.push(JSON.parse(chunks.join(''))); } catch { /* Skip malformed structured data. */ }
      }
      capture = undefined;
    },
  });
  parser.end(html);

  const { posting, company, ambiguous } = findPosting(structuredData, pageUrl);
  if (ambiguous) return {};

  const hostname = new URL(pageUrl).hostname;
  const names = [metadata.get('og:title'), metadata.get('twitter:title'), pageTitle]
    .map(title => metadataNames(title ?? '', hostname)).find(names => names.title);
  const title = readText(posting?.title, 180) ?? readText(names?.title, 180);
  if (!posting && !title) return {};

  return {
    title,
    company: company ?? readText(names?.company, 180),
    notes: readText(posting?.description, 8000)
      ?? readText(metadata.get('og:description') ?? metadata.get('description'), 8000),
  };
}

async function readPage(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let remaining = maxPageBytes;
  try {
    while (remaining > 0) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value.subarray(0, remaining), { stream: true }));
      remaining -= value.byteLength;
    }
    return chunks.join('') + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function loadJobDetails(link: string, request: RequestPage, signal: AbortSignal): Promise<JobDetails> {
  const parsed = opportunityFields.shape.link.safeParse(link);
  if (!parsed.success || !parsed.data) throw new Error('Enter a complete job link first.');
  const url = new URL(parsed.data);
  if (url.username || url.password) throw new Error('Use a job link without sign-in credentials.');

  let response: Response;
  try {
    response = await request(url.href, {
      signal,
      credentials: 'omit',
      headers: { Accept: 'text/html, application/xhtml+xml' },
    });
  } catch {
    throw new Error('The job page could not be reached. Check your connection or enter the details manually.');
  }

  const contentType = response.headers.get('content-type');
  if (!response.ok || (contentType && !/html/i.test(contentType))) {
    await response.body?.cancel().catch(() => {});
    throw new Error(unavailable);
  }

  let html: string;
  try {
    html = await readPage(response);
  } catch {
    throw new Error('The job page could not be read. Try again or enter the details manually.');
  }

  const details = parseJobDetails(html, response.url || url.href);
  if (!Object.values(details).some(Boolean)) throw new Error(unavailable);
  return details;
}

export function fillBlankJobFields(draft: OpportunityFields, details: JobDetails): OpportunityFields {
  return {
    ...draft,
    title: draft.title.trim() ? draft.title : details.title ?? draft.title,
    company: draft.company.trim() ? draft.company : details.company ?? draft.company,
    notes: draft.notes.trim() ? draft.notes : details.notes ?? draft.notes,
  };
}
