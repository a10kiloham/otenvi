/**
 * Anthropic provider via the official SDK. Vision input is a base64 JPEG content block; the model id
 * comes from the `ai_anthropic_model` setting (default claude-sonnet-5-5). Adaptive thinking is the
 * default on current models; we only set `output_config.effort` on models that accept it.
 */
import Anthropic from '@anthropic-ai/sdk';
import { requestImages, type CompletionRequest, type CompletionResult } from './types.js';

export function supportsEffort(model: string): boolean {
  return /^claude-(fable|mythos|opus-5|opus-4-[6-9]|sonnet-5|sonnet-4-[6-9]|haiku-5)/.test(model);
}

export async function anthropicComplete(req: CompletionRequest): Promise<CompletionResult> {
  const client = new Anthropic({ apiKey: req.apiKey, maxRetries: 1, timeout: req.timeoutMs ?? 90_000 });
  const content: Anthropic.ContentBlockParam[] = [];
  for (const img of requestImages(req)) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.toString('base64') } });
  content.push({ type: 'text', text: req.text });
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    model: req.model,
    max_tokens: req.maxTokens ?? 4096,
    system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
  };
  if (supportsEffort(req.model)) params.output_config = { effort: req.effort ?? 'low' };
  let res: Anthropic.Message;
  try {
    res = await client.messages.create(params);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Anthropic rejected the API key (401)');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Anthropic rate limit (429) — try again shortly');
    if (e instanceof Anthropic.APIError) throw new Error(`Anthropic API error ${e.status ?? ''}: ${e.message}`);
    throw e;
  }
  if (res.stop_reason === 'refusal') throw new Error(`Anthropic declined the request (${res.stop_details?.category ?? 'refusal'})`);
  const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n');
  const u = res.usage;
  return {
    text,
    model: res.model || req.model,
    inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    outputTokens: u.output_tokens ?? 0,
    stopReason: res.stop_reason ?? null,
  };
}
