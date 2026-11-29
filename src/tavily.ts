import { z } from 'zod';
import type { Requester } from './ai.ts';
import { listingKey, listingUrl, type JobConditions } from './workflow.ts';

const resultSet = z.object({ results: z.array(z.unknown()) });
const page = z.object({
  title: z.string().trim().min(1),
  url: listingUrl,
  content: z.string().nullish(),
});

export async function findJobPages(
  key: string, conditions: JobConditions, request: Requester, signal: AbortSignal,
) {
  const query = `${conditions.roles} ${conditions.location} job vacancies careers`;
  let response: Response;
  try {
    response = await request('https://api.tavily.com/search', {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query, search_depth: 'basic', max_results: 12, include_answer: false, include_raw_content: false,
      }),
    });
  } catch {
    throw new Error('Tavily did not respond. Check your connection and try again.');
  }
  if ([401, 403].includes(response.status)) throw Error('Tavily rejected the API key. Check it in Settings.');
  if ([402, 429, 432, 433].includes(response.status)) throw Error('Tavily reached a rate or billing limit.');
  if (!response.ok) throw Error('Tavily could not complete the search. Try again.');

  const parsed = resultSet.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw Error('Tavily returned unreadable search results.');

  const seen = new Set<string>();
  return parsed.data.results.slice(0, 12).flatMap(item => {
    const result = page.safeParse(item);
    if (!result.success) return [];
    const { url, title, content } = result.data;
    const key = listingKey(url);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ url, title: title.slice(0, 250), excerpt: (content ?? '').slice(0, 1500) }];
  });
}
