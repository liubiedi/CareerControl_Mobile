export const providers = {
  openai: {
    name: 'OpenAI',
    url: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4.1-mini',
  },
  deepseek: {
    name: 'DeepSeek',
    url: 'https://api.deepseek.com/chat/completions',
    defaultModel: 'deepseek-v4-flash',
  },
} as const;

export type Provider = keyof typeof providers;
export type Requester = (url: string, init: RequestInit) => Promise<Response>;

export async function askAi(
  id: Provider,
  key: string,
  model: string,
  question: string,
  request: Requester,
  signal?: AbortSignal,
) {
  const prompt = question.trim();
  if (!prompt || prompt.length > 4000) throw new Error('Enter a question of up to 4,000 characters.');
  const response = await requestAi(id, key, providers[id].url, {
    model: model || providers[id].defaultModel,
    ...(id === 'openai' ? { max_completion_tokens: 800 } : { max_tokens: 800, thinking: { type: 'disabled' } }),
    messages: [
      { role: 'system', content: 'You are a career adviser. Give concise and practical advice. Be clear about assumptions and missing evidence.' },
      { role: 'user', content: prompt },
    ],
  }, request, signal);
  try {
    const result = await response.json();
    const choice = result.choices?.[0];
    const text = choice?.message?.content?.trim();
    if (typeof text === 'string' && text) return {
      text,
      tokens: typeof result.usage?.total_tokens === 'number' ? result.usage.total_tokens : null,
      truncated: choice.finish_reason === 'length',
    };
  } catch {
    // Display a safe error without exposing provider response contents.
  }
  throw new Error(`${providers[id].name} returned no readable response.`);
}


export async function requestAi(
  id: Provider,
  key: string,
  endpoint: string,
  payload: object,
  request: Requester,
  signal?: AbortSignal,
) {
  const provider = providers[id];
  let response: Response;
  try {
    response = await request(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`${provider.name} did not respond. Check your connection and try again.`);
  }

  if (response.status === 401 || response.status === 403) throw new Error(`${provider.name} rejected the key or model access.`);
  if (response.status === 429) throw new Error(`${provider.name} reached a rate or billing limit.`);
  if (!response.ok) throw new Error(`${provider.name} could not complete the request. Check the model name and try again.`);
  return response;
}
