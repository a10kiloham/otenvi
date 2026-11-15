/**
 * OpenRouter provider over its OpenAI-compatible chat completions API (plain `fetch`). One key reaches
 * every hosted model (`anthropic/claude-sonnet-5.5`, `google/gemini-2.5-flash`, `openai/gpt-5`, …);
 * the image goes as a data-URL `image_url` part. `usage: { include: true }` makes OpenRouter return the
 * exact USD charged, which `runCompletion` records instead of a table estimate.
 */
import { requestImages, type CompletionRequest, type CompletionResult } from './types.js';

export const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';
/** attribution headers OpenRouter asks apps to send (shown on its activity page; no user data) */
export const OPENROUTER_APP_HEADERS = { 'HTTP-Referer': 'https://github.com/workshop-inventory', 'X-Title': 'Workshop Inventory' };

export async function openrouterComplete(req: CompletionRequest): Promise<CompletionResult> {
  const content: any[] = [];
  for (const img of requestImages(req)) content.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${img.toString('base64')}` } });
  content.push({ type: 'text', text: req.text });
  const body: Record<string, unknown> = {
    model: req.model,
    messages: [{ role: 'system', content: req.system }, { role: 'user', content }],
    max_tokens: req.maxTokens ?? 4096,
    temperature: 0.2,
    usage: { include: true },
  };
  if (req.effort) body.reasoning = { effort: req.effort }; // ignored by models without reasoning
  let res: Response;
  try {
    res = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${req.apiKey}`, 'content-type': 'application/json', ...OPENROUTER_APP_HEADERS },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(req.timeoutMs ?? 90_000),
    });
  } catch (e) { throw new Error(`OpenRouter request failed: ${(e as Error).message}`); }
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j?.error) {
    const status = res.ok ? j?.error?.code ?? 0 : res.status;
    const msg = j?.error?.message ?? res.statusText;
    if (status === 401) throw new Error('OpenRouter rejected the API key (401)');
    if (status === 402) throw new Error('OpenRouter: insufficient credits (402) — top up at openrouter.ai');
    if (status === 404) throw new Error(`OpenRouter: unknown model "${req.model}" (404)`);
    if (status === 429) throw new Error('OpenRouter rate limit (429) — try again shortly');
    throw new Error(`OpenRouter error ${status}: ${msg}`);
  }
  const choice = j?.choices?.[0];
  if (!choice) throw new Error('OpenRouter returned no choices');
  const c = choice.message?.content;
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((p: any) => p?.text ?? '').join('\n') : '';
  const u = j.usage ?? {};
  const cost = typeof u.cost === 'number' ? u.cost : null;
  return { text, model: j.model || req.model, inputTokens: u.prompt_tokens ?? 0, outputTokens: u.completion_tokens ?? 0, stopReason: choice.finish_reason ?? null, costUsd: cost };
}
